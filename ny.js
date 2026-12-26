// 🎄 New Year mode (S.ny): an advent calendar on top of the usual rules. Without S.ny nothing here changes the tournament.
// Before a battle the host opens a window: r.win = {k, at, n, ...}. The content is drawn when the window is opened,
// so there is no secret order to peek at. Loaded before the main script and shares its globals.
const NYK = {
  gift:   {i: '🎁', n: 'Подарки под ёлкой', d: 'каждый выбирает закрытую коробку, последний по очкам — первым'},
  grinch: {i: '😈', n: 'Гринч', d: 'станет первым по опыту — украдёт по 15% очков у остальных; не станет — отдаст каждому по 150'},
  blizz:  {i: '🌨️', n: 'Метель', d: 'таблица лидеров и очки спрятаны на 3 боя, потом всё откроется разом'},
  candy:  {i: '🍬', n: 'Конфета', d: 'всем +100, а бой обычный'},
  bell:   {i: '🕛', n: 'Бой курантов', d: 'последний бой: на колесе сразу три условия'},
};
const GIFTS = {
  mand: {i: '🍊', n: 'Мандарины', d: '+300 очков'},
  card: {i: '🃏', n: 'Карта', d: 'случайная карта в руку'},
  star: {i: '⭐', n: 'Звезда с ёлки', d: 'очки этого боя ×1.5'},
  snow: {i: '☃️', n: 'Снежок', d: '−200 любому сопернику'},
  swap: {i: '🔄', n: 'Обмен', d: 'забери подарок у другого, ему останется пустая коробка'},
  coal: {i: '🪨', n: 'Уголёк', d: '−200 очков'},
  none: {i: '📦', n: 'Пустая коробка', d: 'ничего'},
};
const BLIZZ_LEN = 3, GRINCH_CUT = 0.15, GRINCH_PAY = 150, TREE_X = 1.25;
const nyWin = r => S?.ny && NYK[r.win?.k] ? r.win : null;
const nyKind = (r, k) => nyWin(r)?.k === k;
const nyShuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const nyPl = (n, a, b, c) => n % 10 === 1 && n % 100 !== 11 ? a : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? b : c;

/* ---------- calendar ---------- */
function nyTotal() {
  const N = S.rounds.length, t = {gift: 0, grinch: 2 * S.players.length, blizz: 3, candy: 0, bell: 1};
  const rest = Math.max(0, N - 1 - t.grinch - t.blizz);
  t.gift = Math.min(rest, Math.round(N * 0.3)); t.candy = rest - t.gift;
  return t;
}
const nyOpened = () => S.rounds.filter(nyWin).sort((a, b) => a.win.at - b.win.at);
function nyLeft() {
  const t = nyTotal();
  for (const r of nyOpened()) t[r.win.k] = Math.max(0, t[r.win.k] - 1);
  return t;
}
function nyDraw() {
  const n = S.rounds.filter(r => !r.closed && !nyWin(r)).length; // windows still to open, this one included
  if (n <= 1) return 'bell';
  const left = nyLeft(), snowing = !!blizzNow();
  if (!snowing && left.blizz > 0 && n <= 3 * left.blizz) return 'blizz'; // keep room for the blizzards that are left
  const bag = ['gift', 'grinch', 'candy', ...(snowing ? [] : ['blizz'])].flatMap(k => Array(left[k]).fill(k));
  return bag.length ? bag[Math.floor(Math.random() * bag.length)] : 'candy';
}
function nyOpen(rid) {
  const r = S.rounds.find(x => x.id === rid); if (!r || r.closed || nyWin(r)) return;
  const k = nyDraw(), last = nyOpened().pop(), w = {k, at: Math.max(Date.now(), (last?.win.at || 0) + 1), n: nyOpened().length + 1};
  if (k === 'grinch') { // everyone gets the role the same number of times
    const c = Object.fromEntries(S.players.map(p => [p.id, 0]));
    for (const x of nyOpened()) if (x.win.k === 'grinch' && x.win.pid in c) c[x.win.pid]++;
    const mn = Math.min(...Object.values(c));
    w.pid = nyShuffle(S.players.filter(p => c[p.id] === mn))[0].id;
  }
  if (k === 'gift') { // the last by points chooses first; in a blizzard the order is random, it would give the table away
    const {T} = compute(), ps = nyShuffle(S.players);
    w.order = (blizzNow() ? ps : ps.sort((a, b) => T[a.id].total - T[b.id].total)).map(p => p.id);
    w.picks = {}; w.boxes = S.players.length + 1;
  }
  r.win = w; NYSEEN[rid] = w.at; save(); render();
  fxPush(next => windowFX(r, next));
}
function nyRemove(rid) {
  const r = S.rounds.find(x => x.id === rid); if (!r?.win) return;
  const had = CV.events?.some(e => e.rid === 'gift:' + rid);
  delete r.win; delete NYSEEN[rid]; save(); render();
  if (had) api({action: 'events', rid: 'gift:' + rid, events: []}).then(j => { if (j) render(); });
}

/* ---------- 🎁 gifts ---------- */
const giftPending = r => nyKind(r, 'gift') && (!r.win.openAt || S.players.some(p => r.win.got[p.id] === 'swap' || (r.win.got[p.id] === 'snow' && !r.win.tgt?.[p.id])));
const giftNext = w => w.order.find(pid => !Object.values(w.picks).includes(pid));
function giftPick(rid, i) {
  const r = S.rounds.find(x => x.id === rid), w = r.win; if (w.openAt) return;
  if (w.picks[i]) delete w.picks[i]; else { const pid = giftNext(w); if (!pid) return; w.picks[i] = pid; }
  save(); render();
}
function giftOpen(rid) {
  const r = S.rounds.find(x => x.id === rid), w = r.win; if (w.openAt || giftNext(w)) return;
  const kinds = ['mand', 'star', 'snow', 'swap', 'coal', ...(API_OK && r.stage !== 3 ? ['card'] : [])];
  let bag = []; while (bag.length < w.boxes) bag.push(...nyShuffle(kinds));
  w.got = {};
  for (let i = 0; i < w.boxes; i++) { if (w.picks[i]) w.got[w.picks[i]] = bag[i]; else w.extra = bag[i]; }
  w.first = {...w.got}; // what was in the boxes before a swap (for the animation)
  const pool = window.TT.POOLS[r.stage] || window.TT.POOLS[2];
  w.card = pool[Math.floor(Math.random() * pool.length)];
  w.openAt = Date.now(); NYSEEN['g' + rid] = w.openAt; save(); render();
  fxPush(next => giftFX(r, next));
  giftCards(r);
}
// a card from a box goes to the hand once no swap can take it away
function giftCards(r) {
  const w = r.win; if (!w.openAt || Object.values(w.got).includes('swap')) return;
  const evs = S.players.filter(p => w.got[p.id] === 'card').map(p => ({key: `gift:${r.id}:${p.id}`, pid: p.id, card: w.card, why: 'подарок'}));
  if (evs.length) return api({action: 'events', rid: 'gift:' + r.id, events: evs}).then(j => { if (j) render(); });
}
function giftSwap(rid, pid, to) {
  const r = S.rounds.find(x => x.id === rid), w = r.win; if (w.got?.[pid] !== 'swap' || !to) return;
  if (to === '-') w.got[pid] = 'none'; else { w.got[pid] = w.got[to]; w.got[to] = 'none'; if (w.tgt) delete w.tgt[to]; }
  save(); render(); giftCards(r);
}
function giftSnow(rid, pid, to) { const w = S.rounds.find(x => x.id === rid).win; (w.tgt ||= {})[pid] = to; save(); render(); }

/* ---------- 🌨️ blizzard ---------- */
let SNOWPEEK = false; // host only: look at the hidden table
function blizzNow() {
  if (!S?.ny) return null;
  const r = nyOpened().filter(x => x.win.k === 'blizz').pop(); if (!r) return null;
  const done = S.rounds.filter(x => x.closedAt && x.closedAt >= r.win.at).length; // a re-opened battle still counts
  return done >= BLIZZ_LEN || S.rounds.every(x => x.closed) ? null : {r, at: r.win.at, left: BLIZZ_LEN - done};
}
const snowHides = () => !SNOWPEEK && !!blizzNow();
const snowRound = r => { if (SNOWPEEK) return false; const b = blizzNow(); return !!b && (!r.closed || (r.closedAt || 0) >= b.at); };
const ptsCell = (r, x) => x && snowRound(r) ? '<b title="Метель: очки откроются позже">❄️</b>' : ptsHTML(x, r.stage);
function snowBoardHTML() {
  const b = blizzNow();
  return `<div class="snowb armor"><div class="sbi">🌨️</div><div class="sbt">Метель! Таблицу замело</div>
    <div class="muted">Очки откроются через ${b.left} ${nyPl(b.left, 'бой', 'боя', 'боёв')}</div>
    <div class="sbp">${S.players.map(p => `<span class="chip">❄️ <b>${esc(p.name)}</b> ${leftHTML(p.id)}</span>`).join('')}</div>
    ${VIEW ? '' : '<button class="small ghost" data-act="snowpeek">👁 Подсмотреть (видно только тебе)</button>'}</div>`;
}

/* ---------- 🎄 tree: toys for wins and missions of stages I–II ---------- */
function treeState() {
  const rs = S.rounds.filter(r => r.stage !== 3), need = rs.length + 1;
  let wins = 0, ms = 0;
  for (const r of rs.filter(r => r.closed)) {
    if (r.won === true) wins++;
    for (const p of S.players) for (const [id, n] of missionList(r.r[p.id])) if (MS[id].pts > 0) ms += n;
  }
  return {wins, ms, have: wins + ms, need, full: wins + ms >= need};
}
function treeHTML() {
  const t = treeState(), toys = ['🔴', '🟡', '🔵', '🟣', '🟠'], rows = [];
  for (let i = 0, w = 1; i < t.need; w++) { const row = []; for (let k = 0; k < w && i < t.need; k++, i++) row.push(`<i>${i < t.have ? toys[i % toys.length] : '·'}</i>`); rows.push(`<div>${row.join('')}</div>`); }
  return `<div class="tree ${t.full ? 'full' : ''}"><div class="tstar">${t.full ? '🌟' : '☆'}</div>${rows.join('')}<div class="trunk"></div>
    <div class="tcap"><b>${Math.min(t.have, t.need)} / ${t.need}</b> ${t.full ? 'Ёлка наряжена! Очки финала ×1.25' : 'игрушек: победы и миссии I–II ступени'}</div></div>`;
}

/* ---------- points (called from calcRound) ---------- */
function nyFactors(r, m) { // multipliers
  if (!S.ny) return;
  const w = nyWin(r);
  if (w?.k === 'gift' && w.openAt) for (const p of S.players) if (w.got[p.id] === 'star') m(p.id, '🎁⭐ ×1.5', 'win', 1.5);
  if (r.stage === 3 && treeState().full) for (const p of S.players) m(p.id, '🎄 ×1.25', 'win', TREE_X);
}
function nyFlat(r, res, first, known) { // added after cards and chaos
  const w = nyWin(r); if (!w) return;
  const add = (pid, v, t) => { const x = res[pid]; if (!x) return; x.pts += v; x.ny = (x.ny || 0) + v; x.mods.push({t: `${t} ${v >= 0 ? '+' : '−'}${fmt(Math.abs(v))}`, c: v >= 0 ? 'win' : 'lose'}); };
  if (w.k === 'candy') for (const p of S.players) add(p.id, 100, '🍬');
  if (w.k === 'grinch' && res[w.pid]) {
    if (!known) return void res[w.pid].mods.push({t: '😈 ⏳', c: 'pend'});
    const others = S.players.filter(p => p.id !== w.pid);
    if (first(w.pid)) { let sum = 0; for (const p of others) { const v = Math.max(0, res[p.id].pts) * GRINCH_CUT; sum += v; add(p.id, -v, '😈'); } add(w.pid, sum, '😈 украл'); res[w.pid].stolen = sum; }
    else { for (const p of others) add(p.id, GRINCH_PAY, '😈'); add(w.pid, -GRINCH_PAY * others.length, '😈 раздал'); }
  }
  if (w.k === 'gift' && w.openAt) for (const p of S.players) {
    const g = w.got[p.id];
    if (g === 'mand') add(p.id, 300, '🍊');
    if (g === 'coal') add(p.id, -200, '🪨');
    if (g === 'snow' && w.tgt?.[p.id]) add(w.tgt[p.id], -200, '☃️');
  }
}

/* ---------- in the battle card ---------- */
function nyCtl(r) {
  if (VIEW || !S.ny || r.closed || nyWin(r)) return '';
  return `<button class="small nybtn" data-nyopen="${r.id}" title="Сначала окошко, потом колесо, потом карты">🗓️ Окошко №${nyOpened().length + 1}</button>`;
}
function nyBanner(r, small) {
  const w = nyWin(r); if (!w) return '';
  const k = NYK[w.k], host = !VIEW && !r.closed, n = pid => `<b>${esc(pName(pid))}</b>`;
  const text = w.k === 'grinch' ? `<b>Гринч — ${esc(pName(w.pid))}</b>: ${k.d}` : `<b>${k.n}</b> — ${k.d}`;
  let body = '';
  if (w.k === 'gift') {
    if (!w.openAt) {
      const nx = giftNext(w);
      body = `<div class="gifts">${Array.from({length: w.boxes}, (_, i) => `<button class="gbox ${w.picks[i] ? 'taken' : ''}" ${host && (w.picks[i] || nx) ? `data-gpick="${r.id}:${i}"` : 'disabled'}><span>🎁</span><small>${w.picks[i] ? esc(pName(w.picks[i])) : '№' + (i + 1)}</small></button>`).join('')}</div>
        <div class="gnext">${nx ? `Выбирает ${n(nx)} <span class="muted">· очередь: ${w.order.map(p => esc(pName(p))).join(' → ')}</span>` : host ? `<button class="primary small" data-gopen="${r.id}">Открыть коробки!</button>` : 'Все выбрали, сейчас откроем…'}</div>`;
    } else {
      const others = pid => S.players.filter(p => p.id !== pid).map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('');
      body = `<div class="gres">${S.players.map(p => {
        const g = w.got[p.id], G = GIFTS[g];
        const more = g === 'snow' ? (host ? ` <select data-gsnow="${r.id}:${p.id}"><option value="">— в кого? —</option>${S.players.filter(o => o.id !== p.id).map(o => `<option value="${o.id}" ${w.tgt?.[p.id] === o.id ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}</select>` : w.tgt?.[p.id] ? ` → ${n(w.tgt[p.id])}` : '')
          : g === 'swap' && host ? ` <select data-gswap="${r.id}:${p.id}"><option value="">— у кого забрать? —</option>${others(p.id)}<option value="-">ни у кого</option></select>`
          : g === 'card' ? `: ${CARDS[w.card].i} ${CARDS[w.card].n}${host && !Object.values(w.got).includes('swap') && !CV.events?.some(e => e.key === `gift:${r.id}:${p.id}`) ? ` <button class="small" data-gcard="${r.id}">Выдать</button>` : ''}` : '';
        return `<div>${n(p.id)} ${G.i} ${G.n}${more} <span class="muted">${g === 'card' ? '' : '· ' + G.d}</span></div>`; }).join('')}</div>`;
    }
  }
  return `<div class="wban nyb ${small ? 'sm' : ''}"><span class="wi">${k.i}</span><span>${text}${body}</span>${host ? `<button class="small ghost" data-nyoff="${r.id}" title="Вернуть окошко в календарь">✕</button>` : ''}</div>`;
}
let NYCAL = (() => { try { return localStorage.getItem('tank-nycal') !== '0'; } catch (e) { return true; } })();
function nyCalHTML() {
  if (!S.ny) return '';
  const op = nyOpened(), left = nyLeft(), N = S.rounds.length;
  return `<section class="cal armor"><button class="calh" data-act="nycal" aria-expanded="${NYCAL}">🎄 Адвент-календарь <span class="muted">${op.length} из ${N}</span><span>${NYCAL ? '▲' : '▼'}</span></button>
    ${NYCAL ? `<div class="calb"><div><div class="doors">${Array.from({length: N}, (_, i) => { const r = op[i]; return r
      ? `<span class="door open ${r.closed ? '' : 'now'}" title="${esc(NYK[r.win.k].n)} · ${esc(roundShort(r))}">${NYK[r.win.k].i}</span>`
      : `<span class="door ${i === op.length ? 'next' : ''}">${i + 1}</span>`; }).join('')}</div>
      <details class="calr"><summary>Что внутри и что осталось</summary>${Object.entries(NYK).map(([k, v]) => `<div class="${left[k] ? '' : 'gone'}">${v.i} <b>${v.n}</b> ×${left[k]} — ${v.d}</div>`).join('')}
        <div class="muted">В коробках: ${Object.entries(GIFTS).filter(([k]) => k !== 'none').map(([, g]) => `${g.i} ${g.n.toLowerCase()} (${g.d})`).join(', ')}.</div>
        <div class="muted">🎄 Каждая победа и каждая миссия в I–II ступенях вешает игрушку. Наряженная ёлка даёт всем ×1.25 на финал. Карты, колесо, миссии и догонялки работают как обычно.</div></details></div>
      ${treeHTML()}</div>` : ''}</section>`;
}

/* ---------- decorations ---------- */
const NYSCENE = `<svg class="scene" viewBox="0 0 640 260" preserveAspectRatio="xMaxYMax slice" aria-hidden="true"><circle cx="530" cy="62" r="30" fill="#f6ecc9"/><circle cx="518" cy="54" r="30" fill="#14284a"/>
  ${[[300, 36], [372, 88], [430, 20], [468, 60], [585, 40], [340, 150], [500, 130]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.6" fill="#dcecff"/>`).join('')}
  <path d="M0 214 Q160 160 330 200 T640 176 V260 H0Z" fill="#27466c"/>
  ${[[250, 214, .8], [296, 206, 1.1], [352, 212, .75], [600, 206, 1.15], [560, 200, .7]].map(([x, y, k]) => `<g transform="translate(${x} ${y}) scale(${k})"><path d="M0-92 L20-56 H11 L30-24 H16 L38 6 H-38 L-16-24 H-30 L-11-56 H-20Z" fill="#16402f"/><path d="M0-92 L12-70 Q0-62-12-70Z M11-56 L22-38 Q8-46 0-38 Q-8-46-22-38 L-11-56Z" fill="#dcebfa" opacity=".85"/></g>`).join('')}
  <path d="M0 236 Q190 200 380 228 T640 216 V260 H0Z" fill="#e2eefa"/></svg>`;
const NYHAT = `<g><path d="M96 22 C102 0 124 -14 150 0 C140 2 139 12 142 22Z" fill="#d93a34"/><rect x="91" y="17" width="56" height="9" rx="4.5" fill="#fff"/><circle cx="152" cy="2" r="6" fill="#fff"/><path d="M42 46 q6-7 14-3 q10-5 20 1 v3 H42Z M166 45 q10-6 20-2 q8-2 12 3 v2 H166Z" fill="#eef6ff"/></g>`;
function garlandSVG() {
  const cols = ['#ff6257', '#ffcb5c', '#5fd08a', '#7db9ff'], n = 6, w = 1100 / n; let d = 'M0 4', b = '';
  for (let i = 0; i < n; i++) { d += ` Q${(i + 0.5) * w} 36 ${(i + 1) * w} 4`; for (let k = 1; k < 6; k++) { const t = k / 6, c = (i * 5 + k) % 4; b += `<circle cx="${((i + t) * w).toFixed(0)}" cy="${(4 + 64 * t * (1 - t) + 5).toFixed(0)}" r="4.5" fill="${cols[c]}" style="animation-delay:-${(c * 0.8).toFixed(1)}s"/>`; } }
  return `<svg class="garland" viewBox="0 0 1100 34" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><path d="${d}"/>${b}</svg>`;
}

/* ---------- animations ---------- */
const FXQ = []; // full-screen animations go one after another
function fxPush(fn) { FXQ.push(fn); if (FXQ.length === 1) fxRun(); }
function fxRun() { let used = false; FXQ[0](() => { if (used) return; used = true; FXQ.shift(); if (FXQ.length) fxRun(); }); }
// steps = [[fn, ms before it]]; a click skips to the end, another one closes
function overlayFX(html, cls, steps, hold, done) {
  const el = document.createElement('div'); el.className = 'wfx ' + cls;
  el.innerHTML = `<div class="wbox">${html}<div class="muted wclose">нажми, чтобы пропустить</div></div>`;
  document.body.appendChild(el);
  let k = 0, over = false, closed = false, timer;
  const close = () => { if (closed) return; closed = true; clearTimeout(timer); el.classList.add('out'); setTimeout(() => el.remove(), 300); done(); };
  const finish = () => { over = true; el.querySelector('.wclose').textContent = 'нажми, чтобы закрыть'; timer = setTimeout(close, hold); };
  const next = () => { if (k >= steps.length) return finish(); timer = setTimeout(() => { steps[k++][0](el); next(); }, reduceMotion ? 50 : steps[k][1]); };
  el.addEventListener('click', () => { if (over) return close(); clearTimeout(timer); while (k < steps.length) steps[k++][0](el); finish(); });
  next();
}
function windowFX(r, done) {
  const w = nyWin(r); if (!w) return done();
  const k = NYK[w.k];
  overlayFX(`<div class="wk">🗓️ Адвент-календарь · ${esc(STAGE_NAME[r.stage] === 'Финал' ? 'финал' : STAGE_NAME[r.stage] + ' ступень')} · ${esc(roundShort(r))}</div>
    <div class="bigdoor"><div class="bin">${k.i}</div><div class="leaf">${w.n}</div></div>
    <div class="wress"><div class="wres"><div class="wrn">${w.k === 'grinch' ? `Гринч — ${esc(pName(w.pid))}` : k.n}</div><div class="wrd">${k.d}</div></div></div>`,
  'nyfx k-' + w.k, [[el => el.querySelector('.bigdoor').classList.add('open'), 1300], [el => { el.querySelector('.wres').classList.add('on'); confetti(el.querySelector('.bigdoor'), 40); if (w.k === 'blizz') floaters(el, '❄️', 24); }, 700]], 6000, done);
}
function giftFX(r, done) {
  const w = nyWin(r); if (!w?.openAt) return done();
  const cells = w.order.map(pid => [esc(pName(pid)), w.first[pid]]).concat([['осталась под ёлкой', w.extra]]);
  overlayFX(`<div class="wk">🎁 Подарки под ёлкой</div><div class="gfx">${cells.map(([n, g]) => `<div class="gcell"><div class="gic">🎁</div><div class="gwh">${n}</div><div class="gwt"><b>${GIFTS[g].n}</b><br>${g === 'card' ? `${CARDS[w.card].i} ${CARDS[w.card].n}` : GIFTS[g].d}</div></div>`).join('')}</div>`,
    'nyfx', cells.map(([, g], i) => [el => { const c = el.querySelectorAll('.gcell')[i]; c.classList.add('on'); c.querySelector('.gic').textContent = GIFTS[g].i; confetti(c, 18); }, 1100]), 8000, done);
}
function snowOverFX(at, done) { // the table comes back: who overtook whom
  const {R, T} = compute(), was = Object.fromEntries(S.players.map(p => [p.id, 0]));
  for (const r of S.rounds) if (r.closed && (r.closedAt || 0) < at) for (const p of S.players) was[p.id] += R[r.id][p.id]?.pts || 0;
  const pos = f => Object.fromEntries(S.players.map(p => [p.id, 1 + S.players.filter(o => f(o.id) > f(p.id)).length]));
  const a = pos(id => was[id]), b = pos(id => T[id].total), list = [...S.players].sort((x, y) => T[y.id].total - T[x.id].total);
  overlayFX(`<div class="wk">🌤️ Метель утихла</div><div class="cbig sm">Что под снегом?</div><div class="unsnow">${list.map(p => { const d = a[p.id] - b[p.id]; return `<div><span>${['🥇', '🥈', '🥉'][b[p.id] - 1] || b[p.id]}</span><b>${esc(p.name)}</b><span class="${d > 0 ? 'win' : d < 0 ? 'lose' : 'muted'}">${d > 0 ? '▲' + d : d < 0 ? '▼' + -d : '='}</span><span class="tv">${fmt(T[p.id].total)} <small class="win">+${fmt(T[p.id].total - was[p.id])}</small></span></div>`; }).join('')}</div>`,
    'nyfx', list.map((p, i) => [el => { const x = el.querySelectorAll('.unsnow>div')[list.length - 1 - i]; x.classList.add('on'); if (i === list.length - 1) confetti(x, 80); }, 1200]), 9000, done);
}
const NYSEEN = {};
let NYSNOW = null; // start time of the blizzard seen on the last render
function nyWatch() { // everyone sees what the host opens
  const b = S?.ny ? blizzNow() : null;
  nySnowfall(S?.ny ? (b ? 70 : 22) : 0);
  document.body.classList.toggle('ny', !!S?.ny);
  if (!S?.ny) { NYSNOW = null; if (S) nyWatch.init = true; return; }
  const first = !nyWatch.init; nyWatch.init = true;
  const fresh = (key, at) => { const f = NYSEEN[key] !== at; NYSEEN[key] = at; return f && !first && Date.now() - at < 60000; };
  for (const r of nyOpened()) {
    if (fresh(r.id, r.win.at) && !r.closed) fxPush(next => windowFX(r, next));
    if (r.win.openAt && fresh('g' + r.id, r.win.openAt) && !r.closed) fxPush(next => giftFX(r, next));
  }
  if (NYSNOW && !b) { SNOWPEEK = false; const at = NYSNOW; NYSNOW = null; if (nyOpened().some(r => r.win.at === at)) { render(); fxPush(next => snowOverFX(at, next)); } }
  else NYSNOW = b?.at || null;
}
function nySnowfall(n) {
  let el = document.getElementById('snowfall'); if (reduceMotion) n = 0;
  if ((el?.childElementCount || 0) === n) return;
  el?.remove(); if (!n) return;
  el = document.createElement('div'); el.id = 'snowfall'; el.setAttribute('aria-hidden', 'true');
  el.innerHTML = Array.from({length: n}, () => { const t = 7 + Math.random() * 9; return `<i style="left:${(Math.random() * 100).toFixed(1)}%;font-size:${(8 + Math.random() * 12).toFixed(0)}px;opacity:${(0.25 + Math.random() * 0.45).toFixed(2)};animation-duration:${(n > 40 ? t / 2 : t).toFixed(1)}s;animation-delay:-${(Math.random() * 16).toFixed(1)}s">❄</i>`; }).join('');
  document.body.appendChild(el);
}
