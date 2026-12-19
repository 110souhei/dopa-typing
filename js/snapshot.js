// デバッグ用：遊んでいる途中の状態を、文字にして保存・復元する。画面は知らない。
(() => {
  'use strict';
  const Dopa = (globalThis.Dopa ??= {});
  const { WEAPONS, PASSIVES, SPECIALS, UNIONS, LINES, ENEMIES, FEELS, FIRST_FEEL, LAST_FEEL } = Dopa;

  const NUMS = ['t', 'wave', 'waveT', 'level', 'xp', 'hp', 'combo', 'guard', 'gauge', 'fever', 'clean', 'spd', 'refKpm', 'heat', 'mirrors', 'held', 'rerolls', 'loopAtk', 'pendingLevels', 'pendingChests', 'goldT', 'swarmT'];
  const STATS = ['keys', 'misses', 'kills', 'score', 'maxCombo', 'loops', 'phrases', 'perfect', 'bosses', 'fevers', 'deaths'];
  const OWNED = { weapons: WEAPONS, passives: PASSIVES, specials: SPECIALS, lineBonus: LINES }; // { ID: 数 } の持ちもの
  const FIELD = ['enemies', 'allies', 'bullets', 'missiles', 'gems', 'drones', 'mines', 'puddles', 'zones', 'links', 'inbox'];
  const round = v => Math.round(v * 1000) / 1000;
  const numbers = (from, keys) => Object.fromEntries(keys.filter(k => Number.isFinite(from?.[k])).map(k => [k, round(from[k])]));

  function take(w) {
    const b = w.boss;
    return {
      v: 1, n: numbers(w, NUMS), stats: numbers(w.stats, STATS), solo: !!w.solo, endless: !!w.endless,
      ...Object.fromEntries(Object.keys(OWNED).map(k => [k, { ...w[k] }])), evolved: { ...w.evolved }, unions: Object.keys(w.unions),
      feel: w.feel.name, tides: w.tides.map(([at, name, n]) => [round(at), name, n]),
      foes: w.enemies.filter(e => !e.dead && !e.boss && e.kind !== 'shot').slice(0, 250).map(e => [e.kind, Math.round(e.x), Math.round(e.y), round(e.hp / e.max), e.big ? 1 : 0, ...(e.from ? [e.from, e.color] : [])]),
      boss: b && !b.dead ? { x: Math.round(b.x), y: Math.round(b.y), hp: round(b.hp / b.max), shield: b.shield, stun: round(b.stun) } : null,
    };
  }

  // まっさらな World に入れる。アイテムや敵の名前が変わっていても落ちないように、いまもあるものだけを使う
  function put(w, s) {
    const has = (set, id) => Object.hasOwn(set, id), n = numbers(s.n, NUMS);
    for (const k of FIELD) w[k] = [];
    w.boss = w.prey = w.target = null;
    Object.assign(w, n, { solo: !!s.solo, endless: !!s.endless || w.vs, state: 'run', main: null });
    Object.assign(w.stats, numbers(s.stats, STATS));
    for (const k in OWNED) w[k] = Object.fromEntries(Object.entries(s[k] || {}).filter(([id, v]) => has(OWNED[k], id) && Number.isFinite(v)));
    if (!Object.keys(w.weapons).length) w.weapons = { shot: 1 };
    w.evolved = Object.fromEntries(Object.entries(s.evolved || {}).filter(([id, line]) => w.weapons[id] && has(LINES, line)));
    w.unions = {}; w.fused = {};
    for (const id of Array.isArray(s.unions) ? s.unions : []) {
      const [a, b] = has(UNIONS, id) ? UNIONS[id].of : [];
      if (w.weapons[a] && w.weapons[b] && !w.fused[a] && !w.fused[b]) { w.unions[id] = true; w.fused[a] = b; w.fused[b] = a; }
    }
    w.feel = [...FEELS, FIRST_FEEL, LAST_FEEL].find(f => f.name === s.feel) || w.feel;
    const tides = (Array.isArray(s.tides) ? s.tides : []).filter(t => Array.isArray(t) && Number.isFinite(t[0]) && Number.isFinite(t[2]));
    if (tides[0]?.[0] === 0) w.tides = tides;
    w.tide = w.tides.findLast(t => w.waveT >= t[0]) || w.tides[0];
    w.refresh();
    if (Number.isFinite(n.hp)) w.hp = Math.min(w.maxHp, Math.max(1, n.hp));
    for (const f of Array.isArray(s.foes) ? s.foes : []) {
      const [kind, x, y, ratio, big, from, color] = Array.isArray(f) ? f : [];
      if (!has(ENEMIES, kind) || kind === 'boss' || ![x, y, ratio].every(Number.isFinite)) continue;
      const e = w.spawn(kind, x, y, { age: 1, ...(from ? { from: String(from), color: /^#[0-9a-f]{3,8}$/i.test(color) ? color : '#fff' } : {}) });
      if (big) w.enlarge(e);
      e.hp = e.max * Math.min(1, Math.max(0.01, ratio));
    }
    if (s.boss) {
      w.spawnBoss();
      Object.assign(w.boss, numbers(s.boss, ['x', 'y', 'shield', 'stun']), { age: 1 });
      if (Number.isFinite(s.boss.hp)) w.boss.hp = w.boss.max * Math.min(1, Math.max(0.01, s.boss.hp));
    }
    return w;
  }

  // 前後によけいな文字がついていても、状態の部分だけを取り出す。読めなければ null
  function parse(text) {
    const t = String(text ?? ''), a = t.indexOf('{'), b = t.lastIndexOf('}');
    if (a < 0 || b < a) return null;
    try { const s = JSON.parse(t.slice(a, b + 1)); return s?.v === 1 && s.n && typeof s.n === 'object' ? s : null; } catch { return null; }
  }

  Dopa.Snapshot = { take, put, parse };
})();
