// Vercel serverless function: tournament state + secret cards, stored in Upstash Redis.
//
// GET  /api/state[?pin=1234]   -> { state, cards }   cards = public view (+ own hand for a valid pin,
//                                                    + player pins for the admin header)
// POST /api/state {state}      -> admin (x-admin-key = ADMIN_KEY): save the public tournament state
// POST /api/state {action,...} -> admin actions (sync/start/cancel/reveal/unreveal/copy/events/reset, hof/hofdel)
//                                 or player actions with {pin} (pick)
//
// Secret data lives in a Redis hash (one field per piece, so players never overwrite each other):
//   players        {pid: {pin, deal: {1: [...], 2: [...]}}}
//   draw           {1: n, 2: n, open2: bool}       how many draws happened (only grows)
//   r:<rid>        {stage, started, revealed, steals: [], copies: {pid: {id, tgt}}}
//   p:<rid>:<pid>  {cards: [{id, tgt}], ready, spyDone}
//   ev:<key>       {key, rid, pid, card, why}       extra cards: 🔁 returns, 🩹 lift joker
//   s:<rid>:<pid>  {exp, dmg, blk, spot, frag, alive, at}  battle stats a player sent himself
const crypto = require('crypto');
const TT = require('../cards.js');

// Upstash env names depend on how the store was connected (a custom prefix like STORAGE_ is possible)
const envEnd = suffixes => { for (const sfx of suffixes) { const k = Object.keys(process.env).find(k => k.endsWith(sfx) && process.env[k]); if (k) return process.env[k]; } };
const REDIS_URL = envEnd(['KV_REST_API_URL', 'UPSTASH_REDIS_REST_URL', 'REDIS_REST_URL']);
const REDIS_TOKEN = envEnd(['KV_REST_API_TOKEN', 'UPSTASH_REDIS_REST_TOKEN', 'REDIS_REST_TOKEN']);
// names only (never values) of env vars that look like storage, to explain a broken setup
const storageEnvNames = () => Object.keys(process.env).filter(k => /REDIS|KV_|UPSTASH/.test(k)).sort();
const KEY = 'tank-tournament-state';
const CKEY = 'tank-tournament-cards';
const HKEY = 'tank-tournament-hof'; // 🏛️ hall of fame: [{id, name, at, players, noms, ...}], never touched by reset
async function loadHof() { try { const v = await redis(['GET', HKEY]); const a = v ? JSON.parse(v) : []; return Array.isArray(a) ? a : []; } catch (e) { return []; } }

function memRedis([op, k, ...a]) { // local mock (scripts set globalThis.__TT_MEM = new Map())
  const m = globalThis.__TT_MEM;
  if (op === 'GET') return m.get(k) ?? null;
  if (op === 'SET') { m.set(k, a[0]); return 'OK'; }
  if (op === 'DEL') { m.delete(k); return 1; }
  if (!(m.get(k) instanceof Map)) m.set(k, new Map());
  const h = m.get(k);
  if (op === 'HGETALL') return [...h].flat();
  if (op === 'HSET') { for (let i = 0; i < a.length; i += 2) h.set(a[i], a[i + 1]); return 1; }
  if (op === 'HDEL') { a.forEach(f => h.delete(f)); return 1; }
  throw new Error('mem: ' + op);
}
async function redis(cmd) {
  if (globalThis.__TT_MEM) return memRedis(cmd);
  const r = await fetch(REDIS_URL, {
    method: 'POST',
    headers: {Authorization: `Bearer ${REDIS_TOKEN}`, 'Content-Type': 'application/json'},
    body: JSON.stringify(cmd),
  });
  if (!r.ok) throw new Error('redis ' + r.status);
  return (await r.json()).result;
}
const hset = (field, val) => redis(['HSET', CKEY, field, JSON.stringify(val)]);

async function loadCards() {
  const flat = (await redis(['HGETALL', CKEY])) || [];
  const C = {players: {}, draw: {1: 0, 2: 0, open2: false}, rounds: {}, picks: {}, events: [], stats: {}};
  for (let i = 0; i < flat.length; i += 2) {
    const f = flat[i], v = JSON.parse(flat[i + 1]);
    if (f === 'players') C.players = v;
    else if (f === 'draw') C.draw = v;
    else if (f.startsWith('r:')) C.rounds[f.slice(2)] = v;
    else if (f.startsWith('p:')) C.picks[f.slice(2)] = v;
    else if (f.startsWith('ev:')) C.events.push(v);
    else if (f.startsWith('s:')) { const [, rid, pid] = f.split(':'); (C.stats[rid] ||= {})[pid] = v; }
  }
  return C;
}
const pids = C => Object.keys(C.players);
const pickOf = (C, rid, pid) => C.picks[rid + ':' + pid];
const idsOf = (C, rid, pid) => (pickOf(C, rid, pid)?.cards || []).map(c => c.id);

// hand = dealt so far + extra cards ± magnet steals − everything put on the table
function handOf(C, pid) {
  const P = C.players[pid]; if (!P) return [];
  const cnt = {}, add = (id, n = 1) => { cnt[id] = (cnt[id] || 0) + n; };
  P.deal[1].slice(0, TT.START + 2 * Math.min(TT.MAXDRAW[1], C.draw[1] || 0)).forEach(id => add(id));
  if (C.draw.open2) P.deal[2].slice(0, TT.START + 2 * Math.min(TT.MAXDRAW[2], C.draw[2] || 0)).forEach(id => add(id));
  for (const e of C.events) if (e.pid === pid) add(e.card);
  for (const R of Object.values(C.rounds)) for (const s of R.steals || []) { if (s.to === pid) add(s.card); if (s.from === pid) add(s.card, -1); }
  for (const [k, v] of Object.entries(C.picks)) if (k.split(':')[1] === pid) for (const c of v.cards || []) add(c.id, -1);
  const order = Object.keys(TT.CARDS);
  return order.flatMap(id => Array(Math.max(0, cnt[id] || 0)).fill(id));
}

function phaseOf(C, rid) {
  const R = C.rounds[rid];
  if (!R?.started) return 'idle';
  if (R.revealed) return 'revealed';
  const ps = pids(C).map(p => pickOf(C, rid, p));
  if (!ps.every(x => x?.ready)) return 'picking';
  if (ps.some(x => x.cards.some(c => c.id === 'spy') && !x.spyDone)) return 'spy';
  return 'battle';
}

// cards everyone has to know before the battle: 🧨 🎯 🧭 (+ 🪞/🛡️ that answer a 🎯)
function openOf(C, rid) {
  const out = {};
  for (const p of pids(C)) out[p] = (pickOf(C, rid, p)?.cards || []).filter(c => TT.CARDS[c.id]?.open);
  const addDef = (pid, ids) => { for (const c of pickOf(C, rid, pid)?.cards || []) if (ids.includes(c.id) && !out[pid].some(x => x.id === c.id)) out[pid].push(c); };
  for (const p of pids(C)) for (const c of [...out[p]]) if (c.id === 'pick' && c.tgt && out[c.tgt]) {
    addDef(c.tgt, ['mirror', 'shield']);
    if (idsOf(C, rid, c.tgt).includes('mirror')) addDef(p, ['shield']);
  }
  return out;
}

function view(C, who) {
  const ids = pids(C), v = {players: ids, rounds: {}, hands: {}, events: C.events};
  for (const rid in C.rounds) {
    const ph = phaseOf(C, rid), R = C.rounds[rid];
    const rv = {phase: ph, stage: R.stage, noPick: !!R.noPick, ready: {}, count: {}};
    for (const p of ids) { const x = pickOf(C, rid, p); rv.ready[p] = !!x?.ready; rv.count[p] = x?.ready ? x.cards.length : 0; }
    if (ph === 'battle' || ph === 'revealed') rv.open = openOf(C, rid);
    if (ph === 'revealed') {
      rv.cards = Object.fromEntries(ids.map(p => [p, pickOf(C, rid, p)?.cards || []]));
      rv.copies = R.copies || {}; rv.steals = R.steals || [];
    }
    v.rounds[rid] = rv;
  }
  for (const p of ids) v.hands[p] = handOf(C, p).length;
  v.draw = C.draw;
  v.stats = C.stats;
  if (who.pid) {
    const me = who.pid;
    v.me = {pid: me, hand: handOf(C, me), picks: {}, spy: {}};
    for (const rid in C.rounds) {
      const x = pickOf(C, rid, me); if (x) v.me.picks[rid] = x;
      const s = x?.cards.find(c => c.id === 'spy');
      if (s && phaseOf(C, rid) === 'spy' && !x.spyDone) v.me.spy[rid] = {tgt: s.tgt, cards: pickOf(C, rid, s.tgt)?.cards || []};
    }
  }
  if (who.admin) v.pins = Object.fromEntries(ids.map(p => [p, C.players[p].pin]));
  if (who.badPin) v.badPin = true;
  return v;
}

function cleanCards(cards) {
  return (Array.isArray(cards) ? cards : []).slice(0, 3).map(c => ({id: String(c?.id || ''), ...(c?.tgt ? {tgt: String(c.tgt)} : {})}));
}
function checkPick(C, pid, rid, cards) {
  const R = C.rounds[rid], ph = phaseOf(C, rid), cur = pickOf(C, rid, pid);
  if (!R?.started || ![1, 2].includes(R.stage)) return 'этот бой не принимает карты';
  if (ph === 'spy') { if (!cur?.cards.some(c => c.id === 'spy') || cur.spyDone) return 'выбор карт закрыт'; }
  else if (ph !== 'picking') return 'выбор карт уже закрыт';
  if (cards.length > 2) return 'максимум 2 карты за бой';
  let g = 0, r = 0;
  for (const c of cards) {
    const k = TT.CARDS[c.id]; if (!k) return 'нет такой карты';
    if (k.k === 'g') g++; if (k.k === 'r') r++;
    if (k.target && (!C.players[c.tgt] || c.tgt === pid)) return `${k.n}: выбери соперника`;
    if (!k.target) delete c.tgt;
  }
  if (R.noPick && cards.some(c => c.id === 'pick')) return '🎯 Выбор танка в этом бою нельзя — танк задан категорией';
  if (g > 1) return 'за бой — только одна 🟢 карта';
  if (r > 1) return 'за бой — только одна 🔴 карта';
  const cnt = {};
  for (const id of handOf(C, pid)) cnt[id] = (cnt[id] || 0) + 1;
  for (const c of cur?.cards || []) cnt[c.id] = (cnt[c.id] || 0) + 1;
  for (const c of cards) if (!(cnt[c.id]-- > 0)) return `${TT.CARDS[c.id].n}: этой карты нет в руке`;
  if (ph === 'spy') {
    const s0 = cur.cards.find(c => c.id === 'spy'), s1 = cards.find(c => c.id === 'spy');
    if (!s1 || s1.tgt !== s0.tgt) return 'Шпион уже сыгран — его не убрать';
  }
  return '';
}

function newPin(C) {
  const used = new Set(Object.values(C.players).map(p => p.pin));
  let pin; do pin = String(crypto.randomInt(1000, 10000)); while (used.has(pin));
  return pin;
}
const rnd = () => crypto.randomInt(0, 1 << 30) / (1 << 30);

async function adminAction(C, b) {
  const a = b.action, rid = String(b.rid || '');
  if (a === 'reset') { await redis(['DEL', CKEY]); return loadCards(); }
  if (a === 'sync') {
    const want = (b.players || []).map(String), next = {};
    for (const p of want) next[p] = C.players[p] || {pin: newPin({players: {...C.players, ...next}}), deal: {1: TT.deal(1, rnd), 2: TT.deal(2, rnd)}};
    C.players = next; await hset('players', next); return C;
  }
  if (a === 'start') {
    const stage = +b.stage;
    if (![1, 2].includes(stage)) throw new Error('в финале карт нет');
    if (C.rounds[rid]?.started) return C;
    C.rounds[rid] = {stage, started: true, noPick: !!b.nopick};
    await hset('r:' + rid, C.rounds[rid]);
    if (stage === 2 && !C.draw.open2) { C.draw.open2 = true; await hset('draw', C.draw); }
    return C;
  }
  if (a === 'cancel') {
    const f = ['r:' + rid, ...pids(C).map(p => 'p:' + rid + ':' + p), ...C.events.filter(e => e.rid === rid).map(e => 'ev:' + e.key)];
    await redis(['HDEL', CKEY, ...f]); return loadCards();
  }
  const R = C.rounds[rid];
  if (a === 'reveal') {
    if (phaseOf(C, rid) !== 'battle') throw new Error('сначала все должны выбрать карты');
    R.revealed = true; R.steals = []; R.copies = {};
    for (const p of pids(C)) for (const c of pickOf(C, rid, p)?.cards || []) {
      if (c.id !== 'magnet' || !c.tgt) continue;
      let from = c.tgt, to = p;
      if (idsOf(C, rid, from).includes('shield')) continue;
      if (idsOf(C, rid, from).includes('mirror')) { [from, to] = [to, from]; if (idsOf(C, rid, from).includes('shield')) continue; }
      const hand = handOf(C, from);
      if (hand.length) R.steals.push({by: p, from, to, card: hand[crypto.randomInt(hand.length)]});
    }
    await hset('r:' + rid, R); return C;
  }
  if (a === 'unreveal') {
    if (!R?.revealed) return C;
    R.revealed = false; R.steals = []; R.copies = {};
    await hset('r:' + rid, R); return C;
  }
  if (a === 'copy') {
    if (phaseOf(C, rid) !== 'revealed') throw new Error('карты ещё не вскрыты');
    const pid = String(b.pid), id = String(b.id || '');
    if (!idsOf(C, rid, pid).includes('joker')) throw new Error('у игрока нет Джокера');
    R.copies ||= {};
    if (!id) delete R.copies[pid];
    else {
      const k = TT.CARDS[id], onTable = pids(C).some(p => idsOf(C, rid, p).includes(id));
      if (!k || k.k === 'x' || id === 'pick' || !onTable) throw new Error('Джокер может копировать только 🟢/🔴 карту этого боя');
      if (k.target && (!C.players[b.tgt] || b.tgt === pid)) throw new Error('выбери соперника');
      R.copies[pid] = {id, ...(k.target ? {tgt: String(b.tgt)} : {})};
    }
    await hset('r:' + rid, R); return C;
  }
  if (a === 'events') {
    const old = C.events.filter(e => e.rid === rid).map(e => 'ev:' + e.key);
    if (old.length) await redis(['HDEL', CKEY, ...old]);
    for (const e of b.events || []) {
      if (!TT.CARDS[e.card] || !C.players[e.pid]) continue;
      await hset('ev:' + e.key, {key: String(e.key), rid, pid: String(e.pid), card: e.card, why: String(e.why || '')});
    }
    return loadCards();
  }
  throw new Error('unknown action');
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!globalThis.__TT_MEM && (!REDIS_URL || !REDIS_TOKEN)) return res.status(500).json({error: 'storage not configured', found: storageEnvNames(), adminKeySet: !!process.env.ADMIN_KEY});
  const isAdmin = !!process.env.ADMIN_KEY && req.headers['x-admin-key'] === process.env.ADMIN_KEY;
  try {
    if (req.method === 'GET') {
      const q = req.query || Object.fromEntries(new URL(req.url, 'http://x').searchParams);
      const [v, C, hof] = await Promise.all([redis(['GET', KEY]), loadCards(), loadHof()]);
      const pin = q.pin ? String(q.pin) : '';
      const pid = pin ? pids(C).find(p => C.players[p].pin === pin) : null;
      return res.status(200).json({state: v ? JSON.parse(v) : null, cards: view(C, {admin: isAdmin, pid, badPin: !!pin && !pid}), hof});
    }
    if (req.method !== 'POST') return res.status(405).json({error: 'method not allowed'});
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};

    if (body.pin && body.action === 'pick') {
      const C = await loadCards();
      const pid = pids(C).find(p => C.players[p].pin === String(body.pin));
      if (!pid) return res.status(401).json({error: 'неверный код игрока'});
      const rid = String(body.rid || ''), cards = cleanCards(body.cards);
      const ph = phaseOf(C, rid);
      const err = checkPick(C, pid, rid, cards);
      if (err) return res.status(400).json({error: err, cards: view(C, {pid})});
      const pick = {cards, ready: ph === 'spy' ? true : !!body.ready, spyDone: ph === 'spy' ? !!body.ready : false};
      await hset('p:' + rid + ':' + pid, pick);
      C.picks[rid + ':' + pid] = pick;
      return res.status(200).json({ok: true, cards: view(C, {pid})});
    }

    if (body.pin && body.action === 'copy') { // 🃏 the Joker's owner picks what it copies after the reveal
      const C = await loadCards();
      const pid = pids(C).find(p => C.players[p].pin === String(body.pin));
      if (!pid) return res.status(401).json({error: 'неверный код игрока'});
      try { await adminAction(C, {action: 'copy', rid: body.rid, pid, id: body.id, tgt: body.tgt}); }
      catch (e) { return res.status(400).json({error: String(e.message || e), cards: view(C, {pid})}); }
      return res.status(200).json({ok: true, cards: view(C, {pid})});
    }

    if (body.pin && body.action === 'stats') {
      const C = await loadCards();
      const pid = pids(C).find(p => C.players[p].pin === String(body.pin));
      if (!pid) return res.status(401).json({error: 'неверный код игрока'});
      const rid = String(body.rid || '').slice(0, 40), v = body.vals || {}, out = {at: Date.now()};
      for (const f of ['exp', 'dmg', 'blk', 'spot', 'frag']) {
        const n = v[f] === '' || v[f] == null ? null : Number(String(v[f]).replace(',', '.'));
        if (n != null && !(isFinite(n) && n >= 0 && n < 1e6)) return res.status(400).json({error: 'странное число: ' + f});
        out[f] = n == null ? '' : String(Math.round(n));
      }
      if (out.exp === '') return res.status(400).json({error: 'впиши опыт'});
      out.alive = !!v.alive;
      out.m = {};
      for (const ms of TT.MISSIONS) { const n = Math.max(0, Math.min(ms.multi ? 20 : 1, Math.round(Number(v.m?.[ms.id]) || 0))); if (n) out.m[ms.id] = n; }
      await hset('s:' + rid + ':' + pid, out);
      (C.stats[rid] ||= {})[pid] = out;
      return res.status(200).json({ok: true, cards: view(C, {pid})});
    }

    if (!isAdmin) return res.status(401).json({error: 'wrong admin key'});

    if (body.action === 'hof' || body.action === 'hofdel') {
      let hof = await loadHof();
      if (body.action === 'hof') {
        const e = body.entry, str = JSON.stringify(e || null);
        if (!e || typeof e !== 'object' || !e.id || str.length > 30000) return res.status(400).json({error: 'плохая запись'});
        hof = [...hof.filter(h => h.id !== String(e.id)), {...e, id: String(e.id)}].slice(-100);
      } else hof = hof.filter(h => h.id !== String(body.id));
      await redis(['SET', HKEY, JSON.stringify(hof)]);
      return res.status(200).json({ok: true, hof});
    }
    if (body.action) {
      const C = await adminAction(await loadCards(), body);
      return res.status(200).json({ok: true, cards: view(C, {admin: true})});
    }

    const str = JSON.stringify(body.state ?? null);
    if (str.length > 500000) return res.status(413).json({error: 'too large'});
    await redis(['SET', KEY, str]);
    // cards are drawn after each recorded battle (count only grows, so re-editing a battle is safe)
    const st = body.state;
    if (st?.rounds) {
      const C = await loadCards(), d = {...C.draw};
      const n1 = st.rounds.filter(r => r.stage === 1).length;
      const c1 = st.rounds.filter(r => r.stage === 1 && r.closed).length, c2 = st.rounds.filter(r => r.stage === 2 && r.closed).length;
      d[1] = Math.max(d[1] || 0, Math.min(TT.MAXDRAW[1], c1));
      d[2] = Math.max(d[2] || 0, Math.min(TT.MAXDRAW[2], c2));
      if ((n1 && c1 >= n1) || c2 > 0) d.open2 = true;
      if (JSON.stringify(d) !== JSON.stringify(C.draw)) await hset('draw', d);
    }
    return res.status(200).json({ok: true});
  } catch (e) {
    res.status(500).json({error: String(e.message || e)});
  }
};
