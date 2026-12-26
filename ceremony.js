// 🏆 awards ceremony: nominations, staged reveals, podium. The host drives it, viewers follow (S.cer).
// Loaded before the main script and shares its globals.

/* ---------- nominations: {i, n, d, who: [names], v: text, rows: [{name, txt, k 0..1, win}]} ---------- */
function nominations() {
  const {R, T} = compute(), {rows} = statsData(), P = S.players, out = [], N = P.length;
  const done = S.rounds.filter(r => r.closed && P.every(p => R[r.id][p.id])).sort((a, b) => (a.closedAt || 0) - (b.closedAt || 0));
  if (!done.length) return out;
  const cellOf = (r, p) => r.r[p.id] || {}, tbl = P.map(() => ({})), at = pid => P.findIndex(p => p.id === pid);
  const inc = (k, pid, v = 1) => { const i = at(pid); if (i >= 0) tbl[i][k] = (tbl[i][k] || 0) + v; };
  // the biggest value wins; everyone tied = nobody stands out, no award
  const award = (i, n, d, f, text, opt) => {
    const vals = P.map((p, k) => f(p, k) || 0), mx = Math.max(...vals), win = vals.map(v => v === mx);
    if (!(mx > 0) || (N > 1 && win.every(Boolean))) return;
    const rs = P.map((p, k) => ({name: p.name, txt: text(vals[k], k), k: Math.max(0, vals[k] / mx), win: win[k], val: vals[k]})).sort((a, b) => b.val - a.val);
    out.push({i, n, d, who: P.filter((p, k) => win[k]).map(p => p.name), v: rs[0].txt, rows: rs, opt});
  };
  const num2 = (v, w) => `${fmt(v)} ${w}`, times = (v, a, b, c) => `${fmt(v)} ${nyPl(v, a, b, c)}`;
  const record = f => { // best single battle of every player
    const b = P.map(p => done.reduce((m, r) => { const v = f(r, p) || 0; return v > m.v ? {v, r} : m; }, {v: 0, r: null}));
    return [(p, k) => b[k].v, w => (v, k) => v ? `${num2(v, w)} · ${roundShort(b[k].r)}` : '—'];
  };

  let streak = {pid: null, n: 0};
  for (const r of done) {
    const by = [...P].sort((a, b) => R[r.id][b.id].exp - R[r.id][a.id].exp), e = p => R[r.id][p.id].exp;
    if (N > 1 && e(by[0]) > e(by[1])) {
      inc('top', by[0].id); if (N > 2 && e(by[1]) > e(by[2])) inc('second', by[1].id);
      streak = streak.pid === by[0].id ? {pid: by[0].id, n: streak.n + 1} : {pid: by[0].id, n: 1};
      const t = tbl[at(by[0].id)]; t.streak = Math.max(t.streak || 0, streak.n);
    } else streak = {pid: null, n: 0};
    const icons = wheelsOf(r).map(w => w.i);
    for (const p of P) {
      const x = R[r.id][p.id], c = cellOf(r, p);
      if (!c.alive) inc('dead', p.id);
      if (x.mods.some(m => m.c === 'win' && icons.some(i => m.t.startsWith(i)))) inc('wheel', p.id);
      for (const k of x.cards || []) {
        if (k.cs === 'win') inc('cwin', p.id); if (k.cs === 'lose') inc('close', p.id);
        if (ATTACK.includes(k.id)) { inc('atk', p.id); if (k.tgt) inc('tgt', k.tgt); }
      }
      if (x.stolen) inc('stolen', p.id, Math.round(x.stolen));
      if (x.ny && !nyKind(r, 'grinch')) inc('ny', p.id, Math.round(x.ny));
    }
  }
  const F = k => (p, i) => tbl[i][k], sum = k => (p, i) => rows[i][k];
  const exps = p => done.map(r => R[r.id][p.id].exp), mean = a => a.reduce((s, v) => s + v, 0) / a.length;
  const cv = P.map(p => { const v = exps(p), m = mean(v); return m ? Math.sqrt(mean(v.map(x => (x - m) ** 2))) / m : 9; });

  // for fun
  award('🥈', 'Вечно второй', 'чаще всех приходил вторым по опыту', F('second'), v => times(v, 'раз', 'раза', 'раз'), true);
  award('⚰️', 'Первым в ангар', 'реже всех доживал до конца боя', F('dead'), v => times(v, 'танк потерян', 'танка потеряно', 'танков потеряно'), true);
  if (N > 1) { const lo = P.map(p => Math.min(...exps(p).filter(v => v > 0), 1e9)); award('🥔', 'Картошка турнира', 'самый тихий бой', (p, k) => 1 / lo[k], (v, k) => num2(lo[k], 'опыта'), true); }
  award('🍀', 'Невезучий', 'больше всех карт ушло в молоко', F('close'), v => times(v, 'карта', 'карты', 'карт'));
  award('🎯', 'Главная мишень', 'чаще всех получал чужие карты', F('tgt'), v => times(v, 'атака', 'атаки', 'атак'), true);
  award('🗡️', 'Главный агрессор', 'больше всех атаковал картами', F('atk'), v => times(v, 'атака', 'атаки', 'атак'), true);
  award('🎡', 'Любимчик колеса', 'чаще всех забирал бонус колеса', F('wheel'), v => times(v, 'бой', 'боя', 'боёв'), true);
  award('🎅', 'Любимчик Деда Мороза', 'больше всех получил из подарков и конфет', F('ny'), v => times(v, 'очко', 'очка', 'очков'));
  award('😈', 'Гринч года', 'больше всех украл у своих', F('stolen'), v => times(v, 'очко', 'очка', 'очков'));
  // skills
  award('❤️', 'Бессмертный', 'чаще всех выживал до конца боя', sum('alive'), v => times(v, 'раз', 'раза', 'раз'));
  award('🔦', 'Глаза взвода', 'больше всех урона по засвету', sum('spot'), v => num2(v, 'урона'));
  award('🧱', 'Стальная стена', 'больше всех заблокировал бронёй', sum('blk'), v => num2(v, 'урона'));
  award('💀', 'Мясник', 'больше всех фрагов', sum('frag'), v => times(v, 'фраг', 'фрага', 'фрагов'));
  award('💥', 'Главный дамагер', 'больше всех урона за турнир', sum('dmg'), v => num2(v, 'урона'));
  award('🎖️', 'Охотник за медалями', 'больше всех очков за миссии', sum('mpts'), v => times(v, 'очко', 'очка', 'очков'));
  award('🃏', 'Король карт', 'больше всех сработавших карт', F('cwin'), v => times(v, 'карта', 'карты', 'карт'));
  if (done.length > 3) award('📊', 'Швейцарские часы', 'самый ровный опыт от боя к бою', (p, k) => 1 / (cv[k] + 0.01), (v, k) => `в среднем ${num2(mean(exps(P[k])), 'опыта')}`);
  // records
  let [f, t] = record((r, p) => num(cellOf(r, p).dmg)); award('🚀', 'Залп турнира', 'больше всех урона за один бой', f, t('урона'), true);
  [f, t] = record((r, p) => num(cellOf(r, p).frag)); award('🔪', 'Серийный убийца', 'больше всех фрагов за один бой', f, t('фр.'), true);
  award('🔥', 'На волне', 'самая длинная серия первых мест по опыту', F('streak'), v => times(v, 'бой', 'боя', 'боёв') + ' подряд', true);
  award('💪', 'Тащер', 'чаще всех был первым по опыту', F('top'), v => times(v, 'бой', 'боя', 'боёв'));
  [f, t] = record((r, p) => R[r.id][p.id].exp); award('⭐', 'Бой турнира', 'самый мощный бой', f, t('опыта'));
  // stages
  award('🥾', 'Хозяин песочницы', 'лучший в I ступени', p => T[p.id].s1, v => times(v, 'очко', 'очка', 'очков'), true);
  award('🎓', 'Мастер на все танки', 'лучший во II ступени', p => T[p.id].s2, v => times(v, 'очко', 'очка', 'очков'), true);
  award('🏁', 'Железные нервы', 'лучший в финале', p => T[p.id].s3, v => times(v, 'очко', 'очка', 'очков'), true);
  if (S.cmd?.battles?.length) { const ct = Object.fromEntries(cmdTotals().map(x => [x.p.id, x])); award('📣', 'Лучший командир', 'больше всех очков за одно командование', p => ct[p.id]?.cmds ? ct[p.id].asCmd / ct[p.id].cmds : 0, v => num2(v, 'очков в среднем')); }

  // nobody leaves empty-handed: a player without awards gets one for his strongest number
  for (const [k, p] of P.entries()) if (!out.some(n => n.who.includes(p.name))) {
    const b = STF.map(([id, i, n]) => { const o = P.reduce((s, q, j) => s + (j === k ? 0 : rows[j][id]), 0) / Math.max(1, N - 1); return {id, i, n, v: rows[k][id], q: o > 0 ? rows[k][id] / o : 0}; }).sort((a, b) => b.q - a.q)[0];
    if (b?.v > 0) out.unshift({i: '🤝', n: 'Опора взвода', d: `сильная сторона: ${b.n.toLowerCase()}`, who: [p.name], v: `${b.i} ${fmt(b.v)}`, rows: []});
  }
  // keep the show under control: drop the optional awards of whoever has the most
  while (out.length > 18) {
    const cnt = n => Math.max(...n.who.map(w => out.filter(o => o.who.includes(w)).length)), c = out.filter(n => n.opt);
    if (!c.length) break;
    out.splice(out.indexOf(c.reduce((a, b) => cnt(b) > cnt(a) ? b : a)), 1);
  }
  return out;
}

/* ---------- steps ---------- */
function cerSteps() {
  const list = ranked(compute().T), noms = nominations(), top = Math.min(3, list.length);
  return [{k: 'intro'}, ...noms.map((n, j) => ({k: 'nom', n, j: j + 1, of: noms.length})), ...(raceData().length >= 3 ? [{k: 'race'}] : []), ...(noms.length > 1 ? [{k: 'shelf', noms, list}] : []),
    ...Array.from({length: top}, (_, i) => ({k: 'place', at: top - 1 - i, list})), {k: 'champ', x: list[0], noms}, {k: 'end'}];
}
const CER = {open: false, step: 0, follow: false, dismissed: null, auto: false, reveal: null, timers: []};
const cerCtrl = () => !CER.follow;
const cerLater = (fn, ms) => { const t = setTimeout(fn, ms); CER.timers.push(() => clearTimeout(t)); };
const cerQuiet = () => { CER.timers.forEach(f => f()); CER.timers = []; CER.reveal = null; };
const cerNum = (v, cls = '') => `<b class="cn ${cls}" data-to="${Math.round(v)}">${fmt(v)}</b>`;
const MEDAL = ['🥇', '🥈', '🥉'];

function cerStepHTML(st) {
  const done = S.rounds.filter(r => r.closed).length, sd = statsData();
  if (st.k === 'intro') {
    const s = k => sd.rows.reduce((a, x) => a + x[k], 0);
    return `<div class="ck">Церемония награждения</div><h2 class="ctitle">${S.name.split(' ').map((w, i) => `<span style="animation-delay:${(0.15 + i * 0.12).toFixed(2)}s">${esc(w)}</span>`).join(' ')}</h2>
      <div class="cfacts">${[['боёв сыграно', done], ['побед взвода', sd.wins], ['урона нанесено', s('dmg')], ['танков уничтожено', s('frag')]].filter(x => x[1]).map(([n, v], i) => `<div style="animation-delay:${(0.7 + i * 0.15).toFixed(2)}s">${cerNum(v)}<span>${n}</span></div>`).join('')}</div>`;
  }
  if (st.k === 'nom') return `<div class="ck">Номинация ${st.j} из ${st.of}</div><div class="cico">${st.n.i}</div><h2 class="cbig">${esc(st.n.n)}</h2><div class="csub">${esc(st.n.d)}</div>
    <div class="cwho" aria-live="polite">${st.n.who.map(esc).join(' и ')}</div>
    <div class="cbars">${st.n.rows.map(r => `<div class="${r.win ? 'win' : ''}"><span>${esc(r.name)}</span><i><u style="--k:${r.k.toFixed(3)}"></u></i><b>${esc(r.txt)}</b></div>`).join('') || `<div class="csub"><b>${esc(st.n.v)}</b></div>`}</div>`;
  if (st.k === 'race') { const n = leadChanges(raceData()); return `<div class="ck">Как это было</div><h2 class="cbig">Гонка турнира</h2>${raceSVG()}<div class="csub late">${n ? `Лидер менялся ${n} ${nyPl(n, 'раз', 'раза', 'раз')}` : 'Лидер не отдал первое место ни разу'}</div>`; }
  if (st.k === 'shelf') return `<div class="ck">Перед главным</div><h2 class="cbig">Полка наград</h2><div class="cshelf">${[...S.players].map((p, i) => { const a = st.noms.filter(n => n.who.includes(p.name)); return `<div style="animation-delay:${0.2 + i * 0.25}s"><b>${esc(p.name)}</b><div class="cmed">${a.map((n, k) => `<span title="${esc(n.n)}" style="animation-delay:${(0.5 + i * 0.25 + k * 0.08).toFixed(2)}s">${n.i}</span>`).join('')}</div><small>${a.length} ${nyPl(a.length, 'награда', 'награды', 'наград')}</small></div>`; }).join('')}</div>`;
  if (st.k === 'place') {
    const top = st.list.slice(0, 3), order = top.length === 3 ? [1, 0, 2] : top.length === 2 ? [1, 0] : [0], rest = st.list.slice(3);
    return `<div class="ck">Итоги турнира</div><h2 class="cbig">${st.at === 0 ? 'И чемпион…' : top[st.at].place + '-е место'}</h2>
      <div class="cpod">${order.map(i => { const x = top[i], on = i >= st.at; return `<div class="p${i + 1} ${on ? 'on' : ''} ${i === st.at ? 'now' : ''}">${on ? `<div class="cpn"><span>${MEDAL[x.place - 1] || x.place}</span><b>${esc(x.p.name)}</b>${i === st.at ? cerNum(x.t.total) : `<b class="cn">${fmt(x.t.total)}</b>`}</div>` : '<div class="cpn q">?</div>'}<div class="col">${x.place}</div></div>`; }).join('')}</div>
      ${rest.length ? `<div class="csub">${rest.map(x => `${x.place}. ${esc(x.p.name)} — ${fmt(x.t.total)}`).join(' · ')}</div>` : ''}`;
  }
  if (st.k === 'champ') { const x = st.x, a = st.noms.filter(n => n.who.includes(x.p.name)); return `<div class="crays"></div><div class="ck">Чемпион турнира</div><div class="cico crown">👑</div><h2 class="cname">${esc(x.p.name)}</h2>
    <div class="cscore">${cerNum(x.t.total)} очков</div><div class="cfacts">${[['I ступень', x.t.s1], ['II ступень', x.t.s2], ['Финал', x.t.s3]].map(([n, v]) => `<div>${cerNum(v)}<span>${n}</span></div>`).join('')}</div>
    <div class="cmed">${a.map((n, k) => `<span title="${esc(n.n)}" style="animation-delay:${(1 + k * 0.08).toFixed(2)}s">${n.i}</span>`).join('')}</div>`; }
  const saved = HOF.some(h => h.id === S.hofId);
  return `<div class="cico">${S.ny ? '🎄' : '🏛️'}</div><h2 class="cbig">${S.ny ? 'С Новым годом, танкисты!' : 'Спасибо за турнир!'}</h2>
    <div class="csub">${saved ? 'Турнир уже в Зале славы.' : VIEW ? 'Ведущий сохранит турнир в Зал славы.' : 'Сохрани турнир в Зал славы — он останется там и после «Нового турнира».'}</div>
    <div class="cbtns">${VIEW ? '' : `<button class="primary" data-hof="save">${saved ? 'Обновить в Зале славы' : 'Сохранить в Зал славы'}</button>`}<button data-hof="open">Открыть Зал славы</button></div>`;
}

/* ---------- show ---------- */
function cerCount(box, ms) {
  if (reduceMotion) return;
  for (const el of box.querySelectorAll('.cn[data-to]')) {
    const to = +el.dataset.to, t0 = performance.now(); let raf;
    const tick = t => { const k = Math.min(1, Math.max(0, (t - t0) / ms)); el.textContent = fmt(to * (1 - (1 - k) ** 3)); if (k < 1) raf = requestAnimationFrame(tick); };
    el.textContent = '0'; raf = requestAnimationFrame(tick); CER.timers.push(() => cancelAnimationFrame(raf));
  }
}
function cerFireworks(el, ms) {
  if (reduceMotion) return;
  const cv = el.querySelector('canvas'), g = cv.getContext('2d'), d = Math.min(2, devicePixelRatio || 1), W = innerWidth, H = innerHeight;
  cv.width = W * d; cv.height = H * d; g.scale(d, d);
  const cols = ['#ffcb5c', '#ff6b57', '#7bd35f', '#86b6ea', '#fff3cf', '#c58bf2'], ps = [], t0 = performance.now(); let nextAt = 0, raf, prev = t0;
  const tick = t => {
    const dt = Math.min(0.05, (t - prev) / 1000); prev = t;
    if (t - t0 < ms && t > nextAt) {
      nextAt = t + 260 + Math.random() * 380;
      const x = W * (0.1 + Math.random() * 0.8), y = H * (0.1 + Math.random() * 0.35), c = cols[Math.floor(Math.random() * cols.length)], v = 120 + Math.random() * 130;
      for (let i = 0; i < 54; i++) { const a = i / 54 * 6.283, q = v * (0.55 + Math.random() * 0.45); ps.push({x, y, vx: Math.cos(a) * q, vy: Math.sin(a) * q, l: 1, c}); }
    }
    g.clearRect(0, 0, W, H);
    for (let i = ps.length - 1; i >= 0; i--) {
      const p = ps[i]; p.vx *= 0.975; p.vy = p.vy * 0.975 + 70 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.l -= dt * 0.62;
      if (p.l <= 0) { ps.splice(i, 1); continue; }
      g.globalAlpha = p.l; g.strokeStyle = p.c; g.lineWidth = 2; g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x - p.vx * 0.045, p.y - p.vy * 0.045); g.stroke();
    }
    g.globalAlpha = 1;
    if (t - t0 < ms || ps.length) raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick); CER.timers.push(() => { cancelAnimationFrame(raf); g.clearRect(0, 0, W, H); });
}
function cerPlay(el, st) {
  const box = el.querySelector('.cbox');
  if (st.k === 'nom' && !reduceMotion && S.players.length > 1) { // drum roll: names flicker, then the winner
    const who = box.querySelector('.cwho'), html = who.innerHTML, names = S.players.map(p => p.name); let i = Math.floor(Math.random() * names.length);
    box.classList.add('roll');
    const spin = ms => { who.textContent = names[i++ % names.length]; if (ms < 330) cerLater(() => spin(ms * 1.17), ms); else CER.reveal(); };
    CER.reveal = () => { const auto = CER.auto; cerQuiet(); who.innerHTML = html; box.classList.remove('roll'); box.classList.add('shown'); confetti(who, 36); if (auto) cerAuto(4200); };
    return cerLater(() => spin(60), 500);
  }
  if (st.k === 'intro') cerCount(box, 1800);
  if (st.k === 'place') cerLater(() => { const c = box.querySelector('.now'); if (c) confetti(c, st.at === 0 ? 120 : 50); }, 900);
  if (st.k === 'place') cerCount(box, 1500);
  if (st.k === 'champ') { cerCount(box, 1600); cerFireworks(el, 9000); cerLater(() => confetti(box, 140), 300); }
  if (st.k === 'end' && S.ny) cerFireworks(el, 6000);
  if (CER.auto) cerAuto({race: 7500, champ: 11000, shelf: 7000, intro: 6000}[st.k] || 5000);
}
function cerAuto(ms) { cerLater(() => cerGo(1), ms); }
function cerRender(fx) {
  if (!CER.open || !S) return;
  cerQuiet();
  let el = $('#cer');
  if (!el) { el = document.createElement('div'); el.id = 'cer'; el.className = 'ovl'; el.innerHTML = '<div class="beams"><i></i><i></i><i></i></div><canvas></canvas><div class="cstage"></div>'; document.body.appendChild(el); }
  const steps = cerSteps(); CER.step = Math.min(CER.step, steps.length - 1);
  const st = steps[CER.step], lastStep = CER.step === steps.length - 1; if (lastStep) CER.auto = false;
  el.dataset.k = st.k;
  el.querySelector('.cstage').innerHTML = `<div class="cbox k-${st.k} ${fx ? 'in' : 'shown'}">${cerStepHTML(st)}</div>
    <div class="cprog"><i style="width:${(CER.step + 1) / steps.length * 100}%"></i></div>
    <div class="cnav">${cerCtrl() ? `<button data-cer="prev" ${CER.step ? '' : 'disabled'} aria-label="Назад">◀</button>${lastStep ? '' : `<button class="primary" data-cer="next">Дальше</button><button data-cer="auto" class="${CER.auto ? 'on' : ''}">${CER.auto ? 'Пауза' : 'Авто'}</button>`}` : '<span class="muted">Церемонию ведёт ведущий</span>'}<button data-cer="close" aria-label="Закрыть">✕</button></div>`;
  if (fx) cerPlay(el, st);
}
function cerOpen() {
  CER.open = true; CER.step = 0; CER.follow = false; CER.auto = false;
  if (!VIEW) { S.cer = {on: true, step: 0, at: Date.now()}; save(); }
  cerRender(true);
}
function cerGo(d) {
  if (d > 0 && CER.reveal) return CER.reveal(); // first press ends the drum roll
  const n = cerSteps().length, s0 = CER.step;
  CER.step = Math.max(0, Math.min(n - 1, CER.step + d));
  if (CER.step === s0) return;
  if (!VIEW && S.cer) { S.cer.step = CER.step; save(); }
  cerRender(true);
}
function cerToggleAuto() { CER.auto = !CER.auto; if (CER.auto) { if (CER.reveal) CER.reveal(); else cerGo(1); } else if (CER.reveal) CER.reveal(); else cerQuiet(); const b = $('[data-cer=auto]'); if (b) { b.textContent = CER.auto ? 'Пауза' : 'Авто'; b.classList.toggle('on', CER.auto); } }
function cerShut() { cerQuiet(); CER.open = false; CER.follow = false; CER.auto = false; $('#cer')?.remove(); }
function cerClose() {
  if (CER.follow && S?.cer) CER.dismissed = S.cer.at;
  cerShut();
  if (!VIEW && S?.cer) { S.cer = null; save(); }
}
// viewers and players follow the host's ceremony
function cerWatch() {
  if (!S && CER.open) cerShut();
  if (!VIEW || !S) return;
  const c = S.cer;
  if (c?.on && CER.dismissed !== c.at) {
    if (CER.open && !CER.follow) return; // watching on their own
    const ch = !CER.open || CER.step !== c.step;
    CER.open = true; CER.follow = true; CER.step = c.step;
    if (ch) cerRender(true);
  } else if (CER.follow) cerShut();
}
