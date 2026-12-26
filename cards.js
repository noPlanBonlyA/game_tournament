// Shared card catalog: used by the page (window.TT) and by the API (require).
(function (root) {
  // k: g = 🟢 на себя, r = 🔴 атака/защита, x = 🟣 козырь
  // target: needs an opponent; open: revealed before the battle (affects how everyone plays)
  const CARDS = {
    double: {k: 'g', i: '✖️2', n: 'Удвоение',      d: 'очки за бой ×2'},
    bet:    {k: 'g', i: '🎰', n: 'Ставка',        d: 'первый по опыту — ×2, иначе ×0'},
    turtle: {k: 'g', i: '🐢', n: 'Черепаха',      d: 'выжил до конца боя — +50%'},
    dmg:    {k: 'g', i: '💥', n: 'Урон',          d: 'больше всех урона — +50% (ничья не считается)', stat: 'урон'},
    blk:    {k: 'g', i: '🧱', n: 'Танкист',       d: 'больше всех заблокировал бронёй — +50%', stat: 'блок'},
    spot:   {k: 'g', i: '🔦', n: 'Светляк',       d: 'больше всех урона по засвету — +50%', stat: 'засвет'},
    frag:   {k: 'g', i: '💀', n: 'Мясник',        d: 'больше всех фрагов — +50%', stat: 'фраги'},
    nav:    {k: 'g', i: '🧭', n: 'Штурман',       d: 'выбираешь, на какое направление едут все; бой выигран — +50%', open: true},
    stab:   {k: 'g', i: '📈', n: 'Стабильность',  d: 'не последний по опыту — +30%'},
    master: {k: 'g', i: '🎖️', n: 'Мастер',        d: 'знак классности «Мастер» или I степени — ×2'},
    duel:   {k: 'r', i: '⚔️', n: 'Дуэль',         d: 'у кого больше опыта — забирает 25% очков другого', target: true},
    swap:   {k: 'r', i: '🔄', n: 'Обмен',         d: 'меняетесь опытом (не работает, если у кого-то из вас ✖️2)', target: true},
    pick:   {k: 'r', i: '🎯', n: 'Выбор танка',   d: 'выбираешь сопернику танк; если он всё равно первый — ему ×1.5 (не на Арте, ЛТ, КВ-2, БТ-7 арт.)', target: true, open: true},
    mine:   {k: 'r', i: '💣', n: 'Мина',          d: 'цель последняя по опыту — её очки ×0.5', target: true},
    vamp:   {k: 'r', i: '🧛', n: 'Вампир',        d: 'ты выше цели по опыту — забираешь 15% её опыта', target: true},
    mirror: {k: 'r', i: '🪞', n: 'Зеркало',       d: 'атаки на тебя в этом бою разворачиваются на автора'},
    he:     {k: 'x', i: '🧨', n: 'Только фугасы', d: 'весь бой все едут на фугасах; первый по опыту — ×1.5', open: true, old: true}, // moved to the 🎡 wheel; kept for old decks
    joker:  {k: 'x', i: '🃏', n: 'Джокер',        d: 'после вскрытия становится копией любой 🟢/🔴 карты этого боя (кроме 🎯)'},
    spy:    {k: 'x', i: '🕵️', n: 'Шпион',         d: 'когда все готовы — видишь карты соперника и можешь поменять свою', target: true},
    magnet: {k: 'x', i: '🧲', n: 'Магнит',        d: 'после боя забираешь случайную карту из руки соперника', target: true},
    second: {k: 'x', i: '🔁', n: 'Второй шанс',   d: 'если твоя другая карта не сработала — она вернётся в руку'},
    chaos:  {k: 'x', i: '🌪️', n: 'Хаос',          d: 'первый и последний по опыту меняются очками за бой'},
    shield: {k: 'x', i: '🛡️', n: 'Щит',           d: 'все атаки на тебя в этом бою отменяются'},
  };
  const ATTACK = ['duel', 'swap', 'pick', 'mine', 'vamp', 'magnet'];
  const POOLS = {
    1: ['bet', 'bet', 'dmg', 'dmg', 'turtle', 'frag', 'nav',
        'duel', 'duel', 'mine', 'vamp', 'mirror', 'pick', 'joker', 'spy'],
    2: ['double', 'bet', 'turtle', 'turtle', 'dmg', 'blk', 'spot', 'frag', 'nav', 'stab', 'master',
        'swap', 'duel', 'pick', 'mine', 'vamp', 'mirror', 'shield', 'magnet', 'second', 'chaos'],
  };
  const START = 5;               // cards at the start of a stage
  const MAXDRAW = {1: 5, 2: 8};  // +2 after each of the first N battles of the stage
  const START_G = {1: 2, 2: 3};  // greens among the start cards

  function shuffle(a, rnd) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  // Same cards for everyone, random order. Every draw = 1 🟢 + 1 🔴/🟣.
  // Stage II: 📈 Стабильность always comes in the second half (draws 6–8).
  function deal(stage, rnd = Math.random) {
    const pool = POOLS[stage];
    let g = shuffle(pool.filter(id => CARDS[id].k === 'g' && id !== 'stab'), rnd);
    const r = shuffle(pool.filter(id => CARDS[id].k !== 'g'), rnd);
    if (pool.includes('stab')) g.splice(START_G[stage] + 5 + Math.floor(rnd() * 3), 0, 'stab');
    const sg = START_G[stage], out = [...g.slice(0, sg), ...r.slice(0, START - sg)];
    for (let k = 0; k < MAXDRAW[stage]; k++) out.push(g[sg + k], r[START - sg + k]);
    return out;
  }
  // 🎖️ missions: flat bonus points for a battle (multi = can be done several times)
  const MISSIONS = [
    {id: 'ram',     i: '🐏', n: 'Фраг тараном',           pts: 300,  multi: true},
    {id: 'ammo',    i: '💥', n: 'Взорвать боеукладку',    pts: 500,  multi: true},
    {id: 'oneshot', i: '🎯', n: 'Ваншот (с полной прочности одним выстрелом)', pts: 400, multi: true},
    {id: 'fire',    i: '🔥', n: 'Добить пожаром',         pts: 200,  multi: true},
    {id: 'master',  i: '🏅', n: 'Знак «Мастер»',          pts: 500},
    {id: 'warrior', i: '⚔️', n: 'Медаль «Воин»',          pts: 400},
    {id: 'wall',    i: '🛡️', n: 'Медаль «Стальная стена»', pts: 300},
    {id: 'sniper',  i: '🔭', n: 'Медаль «Снайпер»',       pts: 300},
    {id: 'cap',     i: '🚩', n: 'Захватить базу до конца', pts: 300},
    {id: 'kolo',    i: '🦁', n: 'Медаль Колобанова',      pts: 2000},
    {id: 'pool',    i: '⭐', n: 'Медаль Пула',            pts: 1000},
    {id: 'tk',      i: '🤦', n: 'Урон по союзнику',       pts: -300},
    {id: 'drown',   i: '🌊', n: 'Утонул / упал с обрыва', pts: -200},
  ];
  // 🎡 wheel of conditions: one condition for the whole platoon, spun by the host before the cards
  // fx: how it changes the points (see calcRound); no fx = just a rule to follow
  const WHEEL = [
    {id: 'he',      i: '🧨', n: 'Только фугасы',       d: 'весь бой все на фугасах; первый по опыту — ×1.5', fx: 'first'},
    {id: 'nogold',  i: '🪙', n: 'Без голды',           d: 'только базовые снаряды; больше всех урона — ×1.3', fx: 'dmg13'},
    {id: 'hunt',    i: '💀', n: 'Охота',               d: '+200 очков за каждый фраг', fx: 'hunt'},
    {id: 'meat',    i: '💥', n: 'Мясорубка',           d: 'больше всех урона — ×1.5', fx: 'dmg'},
    {id: 'wall',    i: '🧱', n: 'Стальная стена',      d: 'больше всех заблокировал бронёй — ×1.5', fx: 'blk'},
    {id: 'eyes',    i: '🔦', n: 'Глаза взвода',        d: 'больше всех урона по засвету — ×1.5', fx: 'spot'},
    {id: 'alive',   i: '🐢', n: 'Выжить любой ценой',  d: 'выжил до конца боя — +30%', fx: 'alive'},
    {id: 'nocons',  i: '🧰', n: 'Без расходников',     d: 'ремкомплект, аптечку и огнетушитель не жмём; выжил — +50%', fx: 'alive50'},
    {id: 'team',    i: '🏆', n: 'Только победа',       d: 'победа — всем ×1.3, поражение — всем ×0.8', fx: 'team'},
    {id: 'gold',    i: '✨', n: 'Золотой бой',          d: 'очки всех за бой ×1.5', fx: 'gold'},
    {id: 'under',   i: '🔄', n: 'Перевёртыш',          d: 'последний по опыту — ×2', fx: 'under'},
    {id: 'king',    i: '👑', n: 'Охота на короля',     d: 'обогнал по опыту лидера турнира — +30%', fx: 'king'},
    {id: 'dice',    i: '🎲', n: 'Кубики',              d: 'каждому случайный множитель от ×0.5 до ×2 — выпадает сразу', fx: 'dice'},
    {id: 'medals',  i: '🎖️', n: 'Охота за медалями',   d: 'очки миссий в этом бою ×2', fx: 'missions'},
    {id: 'silence', i: '🤐', n: 'Тишина в эфире',      d: 'без голосовой связи — только пинги и чат'},
    {id: 'flank',   i: '🧭', n: 'Один фланг',          d: 'весь взвод едет на одно направление, разъезжаться нельзя'},
    {id: 'nobush',  i: '🌳', n: 'Без кустов',          d: 'играем агрессивно: стоять в кусте больше 10 секунд нельзя'},
    {id: 'calm',    i: '☕', n: 'Тихий час',            d: 'пустой сектор — ничего не добавляет'},
  ];
  const api = {CARDS, ATTACK, POOLS, START, MAXDRAW, deal, MISSIONS, WHEEL};
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TT = api;
})(this);
