// ルール部分のテスト。実行: node --test "tests/*.test.js"
const test = require('node:test'), assert = require('node:assert/strict');
const { run } = require('./load.js');
['js/data.js', 'js/world.js'].forEach(run);
const { World, SPECIALS, WEAPONS, PASSIVES, UNIONS, UNION_MUL, LINES, MAX_LV } = Dopa;
const step = (w, sec) => { for (let i = 0; i < sec * 60; i++) w.step(1 / 60); };
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(b)), `${msg || ''} ${a} ≠ ${b}`);
// 敵が勝手に出てこない、静かな場所
const quiet = (over = {}, opt = {}) => { const w = new World({ practice: true, difficulty: 'normal', rng: () => 0.5, ...opt }); Object.assign(w, { updateSpawns() {}, enemies: [] }, over); w.refresh(); return w; };
const dummy = (w, x, y, over = {}) => w.spawn('tank', x, y, { hp: 1e7, max: 1e7, age: 1, spd: 0, ar: 0, mr: 0, ...over });

test('打鍵で弾が出て敵が減り、打たないとやられる', () => {
  const a = new World({ difficulty: 'easy' });
  for (let i = 0; i < 200; i++) { a.hitKey('a'); step(a, 0.15); }
  assert.ok(a.stats.kills > 10);
  const b = new World({ difficulty: 'normal' });
  step(b, 120);
  assert.equal(b.state, 'dead');
  const c = new World({ difficulty: 'normal', practice: true });
  step(c, 60);
  assert.equal(c.state, 'run');
  assert.equal(c.hp, 100);
});

test('ミスでコンボ半減、バックスペースがあれば帳消し', () => {
  const w = new World();
  for (let i = 0; i < 40; i++) w.hitKey('a');
  w.miss();
  assert.equal(w.combo, 20);
  w.apply({ type: 'passive', id: 'guard' });
  w.miss();
  assert.equal(w.combo, 20);
  w.miss();
  assert.equal(w.combo, 10);
});

test('ゲージは満タンのときだけ解放できる', () => {
  const w = new World();
  assert.equal(w.burst(), false);
  for (let i = 0; i < 130; i++) w.hitKey('a');
  assert.ok(w.burstReady);
  assert.equal(w.burst(), true);
  assert.ok(w.fever > 0 && w.gauge === 0);
  assert.equal(w.burst(), false);
});

test('周回ボーナスは打鍵数に比例し、短いテキストでは稼げない', () => {
  const w = new World();
  for (let i = 0; i < 5; i++) w.hitKey('a');
  assert.equal(w.loopDone(), 0);
  assert.equal(w.stats.loops, 1);
  assert.equal(w.loopAtk, 0);
  for (let i = 0; i < 400; i++) w.hitKey('a');
  assert.equal(w.loopDone(), 1);
  assert.ok(Math.abs(w.loopAtk - 0.05) < 1e-9);
  assert.equal(w.pendingChests, 1);
});

test('ボスの盾は文節で割れ、ノーミスなら2枚', () => {
  const w = new World({ practice: true });
  w.spawnBoss();
  const n = w.boss.shield;
  w.phraseDone(false); assert.equal(w.boss.shield, n - 1);
  w.phraseDone(true); assert.equal(w.boss.shield, n - 3);
  w.phraseDone(true); assert.equal(w.boss.shield, 0);
  assert.ok(w.boss.stun > 0);
});

test('武器Lv5＋対応する強化で進化が出る。すべて取り切っても選択肢は3つ', () => {
  const tryEvolve = (w, id) => {
    w.refresh();
    const c = w.evolutions().find(x => x.id === id);
    assert.ok(c, id);
    w.apply(c);
    for (let i = 0; i < 120; i++) { w.hitKey('a'); if (i % 8 === 0) w.phraseDone(true); w.spawn('tank', 170, 0, { age: 1 }); step(w, 0.1); }
    assert.ok((w.stats.dmg[id] || 0) > 0, `${id} の進化後がダメージを出していない`);
  };
  for (const id in WEAPONS) {
    assert.equal(WEAPONS[id].lv.length, MAX_LV);
    if (id === 'shot') continue;
    assert.equal(PASSIVES[WEAPONS[id].pair].line, WEAPONS[id].line, `${id} の進化の相手が同じ系統でない`);
    const w = new World({ practice: true });
    w.weapons[id] = MAX_LV; w.passives[WEAPONS[id].pair] = 1;
    tryEvolve(w, id);
  }
  for (const k in LINES) { // 打鍵弾は系統ごとに進化先が変わる
    const w = new World({ practice: true }), id = Object.keys(WEAPONS).find(x => WEAPONS[x].line === k);
    w.weapons.shot = MAX_LV; w.weapons[id] = 4; w.refresh();
    assert.equal(w.evolutions().length, 0);
    w.passives[WEAPONS[id].pair] = 5;
    tryEvolve(w, 'shot');
    assert.equal(w.weapon('shot'), WEAPONS.shot.evos[k].stat);
  }
  const w = new World({ practice: true });
  w.apply(w.choices()[0]); // 最初の1回だけは系統の数だけ並ぶ
  for (let i = 0; i < 110; i++) { const c = w.choices(); assert.equal(c.length, 3); assert.equal(new Set(c.map(x => x.id)).size, 3); w.apply(c[0]); }
});

const special = (w, id) => w.apply({ type: 'special', id, lv: (w.specials[id] || 0) + 1, line: id === 'major' ? w.main : null });

test('宝箱は特別強化だけを3つ出し、攻撃・ステータスの枠を使わない', () => {
  const w = new World({ practice: true }), seen = new Set();
  for (const id of ['bolt', 'nova']) w.apply({ type: 'weapon', id, line: WEAPONS[id].line, lv: 1 });
  w.apply({ type: 'passive', id: 'crit', line: 'exact', lv: 1 });
  for (let i = 0; i < 60; i++) {
    w.pendingChests = 1;
    const own = JSON.stringify([w.weapons, w.passives]), { offer, picks } = w.openChest();
    assert.equal(w.pendingChests, 0);
    assert.equal(offer.length, 3); assert.equal(new Set(offer.map(c => c.id)).size, 3);
    assert.ok(picks === 1 || picks === 2);
    for (const c of offer) assert.ok(['special', 'heal', 'gauge', 'score'].includes(c.type));
    w.apply(offer[0]); seen.add(offer[0].id);
    assert.equal(JSON.stringify([w.weapons, w.passives]), own);
  }
  for (const id in SPECIALS) assert.ok((w.specials[id] || 0) <= SPECIALS[id].max, id);
  assert.ok(seen.size >= 8, [...seen].join());
});

test('ダメージ：威力は「基礎＋ステータス×反映率」で、カードの内訳と合う', () => {
  const w = quiet({ weapons: { shot: 1, bolt: 3, mine: 2, clone: 1 }, passives: { mag: 2, atk: 1, hp: 1 } });
  w.spd = 200; w.clean = 40;
  const s = w.st, b = WEAPONS.bolt.lv[2], m = WEAPONS.mine.lv[1];
  assert.equal(s.ap, 10 + 28); assert.equal(s.ad, 10 + 14 + 3); // 厚紙は、Lvごとに物攻+3のおまけつき
  assert.deepEqual([s.any, s.spd, s.acc, s.hp, s.army], [38, 200, 40, 135, 1]);
  near(w.raw('bolt'), b.dmg + b.ap * s.ap + b.spd * 200);
  near(w.raw('mine'), m.dmg + m.ad * s.ad + m.hp * 135);
  for (const id in w.weapons) near(Dopa.parts(w.weapon(id), s, w.boost(id)).reduce((n, x) => n + x[1], 0), w.raw(id), id);
  for (const id in WEAPONS) for (const x of [...WEAPONS[id].lv, WEAPONS[id].evo, ...Object.values(WEAPONS[id].evos || {}).map(e => e.stat)]) // 反映率のない武器はない
    if (x) assert.ok(x.dmg > 0 && (x.ad || x.ap || x.any), id);
});

test('ダメージ：物理は物防、魔法は魔防で減り、確定は減らない。朱肉は防御を無視して上乗せ', () => {
  const lost = (w, src, over) => { const e = dummy(w, 300, 0, over); w.damage(e, 1000, src); return 1e7 - e.hp; };
  const w = quiet({ weapons: { shot: 1, bolt: 1, orbit: 1, snipe: 1 } });
  assert.deepEqual(['bolt', 'orbit', 'snipe', 'fever'].map(x => w.typeOf(x)), ['magic', 'phys', 'true', 'true']);
  near(lost(w, 'orbit', { ar: 100 }), 500); near(lost(w, 'orbit', { mr: 100 }), 1000);
  near(lost(w, 'bolt', { mr: 100 }), 500); near(lost(w, 'bolt', { ar: 100 }), 1000);
  near(lost(w, 'snipe', { ar: 100, mr: 100 }), 1000);
  w.passives.pure = 5; w.refresh();
  near(lost(w, 'orbit', { ar: 100 }), 760);
  // 打鍵弾は、物攻と魔攻の高いほうの種類になる
  w.passives.mag = 1; w.refresh(); assert.equal(w.typeOf('shot'), 'magic');
  w.passives.atk = 2; w.refresh(); assert.equal(w.typeOf('shot'), 'phys');
});

test('ダメージ：早打ち・集中線は打つ速さと正確さを攻撃力に変える。レベルでも少しずつ増える', () => {
  const w = quiet({ passives: { tempo: 5, zone: 5 } });
  w.spd = 200; w.clean = 80;
  near(w.st.ad, 10 + 200 * 0.19 + 80 * 0.5); near(w.st.ap, w.st.ad);
  w.specials.color = 2; w.refresh(); near(w.st.ad, (10 + 38 + 40) * 1.5);
  const v = quiet(), before = v.st.ad; v.level = 11; v.refresh(); near(v.st.ad, before + 10 * Dopa.GROW_ATK);
});

test('合体：決まった2つがどちらもLv3以上になると出て、1枠にまとまって威力が上がる', () => {
  for (const [k, u] of Object.entries(UNIONS)) {
    assert.ok(u.of.every(id => WEAPONS[id]), k);
    const w = quiet({ weapons: { shot: 1, [u.of[0]]: 3, [u.of[1]]: 2 } });
    w.main = WEAPONS[u.of[0]].line || WEAPONS[u.of[1]].line;
    assert.equal(w.unionable().length, 0, k);
    w.weapons[u.of[1]] = 3; w.refresh();
    const c = w.choices().find(x => x.type === 'union');
    assert.equal(c?.id, k);
    const used = w.slotsUsed(w.weapons), raw = w.raw(u.of[0]), [a, b] = u.of, pt = { ...w.points };
    w.apply(c);
    assert.equal(w.slotsUsed(w.weapons), used - 1);
    near(w.raw(a), raw * UNION_MUL, k);
    if (WEAPONS[a].line) assert.ok(w.points[WEAPONS[a].line] > pt[WEAPONS[a].line]);
    assert.equal(w.unionable().length, 0);
    assert.ok(w.pool().some(x => x.id === b && x.lv === 4), '合体のあとも、それぞれ強化できる');
  }
  const w = quiet({ weapons: { shot: 1, bolt: 3, nova: 3, frost: 5 } });
  assert.equal(w.unionable().length, 0, '決まった組でなければ合体しない');
  // 1つの武器が合体できるのは1回だけ
  Object.assign(w.weapons, { orbit: 3, necro: 3 }); w.refresh();
  assert.deepEqual(w.unionable().map(c => c.id).sort(), ['halo', 'static', 'wail', 'zap']);
  w.apply({ type: 'union', id: 'zap' });
  assert.deepEqual(w.unionable().map(c => c.id), ['halo']);
});

test('合体：12組それぞれに、合体前にはなかった効果がある', () => {
  const on = (k, over, go) => [false, true].map(joined => {
    const log = {}, w = quiet({ weapons: { shot: 1, ...Object.fromEntries(UNIONS[k].of.map(id => [id, 3])) } }, { emit: t => { log[t] = (log[t] || 0) + 1; } });
    if (joined) w.apply({ type: 'union', id: k });
    Object.assign(w, over?.(w) || {});
    return go(w, log);
  });
  const soul = (x, y) => ({ kind: 'necro', x, y, r: 13, hits: 5, life: 14, of: 'drone', glyph: '縺' });
  const more = (k, [a, b], msg = '') => assert.ok(b > a, `${k} ${msg} ${a} → ${b}`);
  const took = e => 1e7 - e.hp;
  more('zap', on('zap', null, w => { w.addAlly(soul(200, 0)); w.addAlly(soul(200, 200)); const e = dummy(w, 200, 100); step(w, 1 / 60); return took(e); }));
  more('halo', on('halo', null, w => { const e = dummy(w, 225, 0, { dot: 1 }); w.updateEnemies(1 / 60); return took(e); })); // 元の結界は届かず、活字のまわりだけが届く
  more('redline', on('redline', null, w => { dummy(w, 300, 0, { hp: 2e7 }); const e = dummy(w, 150, 0); w.fireSnipe(); return took(e); }));
  more('burst', on('burst', null, w => { w.mines = [{ x: 100, y: 0, t: 1, rot: 0 }]; const e = dummy(w, 130, 0); w.fireNova(true); assert.equal(w.mines.length, 1); return took(e); }));
  more('bomber', on('bomber', null, w => { dummy(w, 300, 0); w.hitKey('a'); let n = 0; for (let i = 0; i < 300; i++) { w.updateSentry(1 / 60); n = Math.max(n, w.missiles.length); } return n; }));
  more('sticky', on('sticky', null, (w, log) => { dummy(w, 150, 0); w.mineArea = [900, 900]; step(w, 5); return log.boom || 0; }));
  more('volley', on('volley', w => ({ weapons: { shot: 3, clone: 3 } }), w => { dummy(w, 300, 0); w.hitKey('a'); return w.bullets.filter(b => b.src === 'clone').length; }));
  more('static', on('static', null, w => { const [x, y] = w.orbitBlades()[0]; dummy(w, x, y); const e = dummy(w, x + 180, y); w.updateOrbit(1 / 60); return took(e); }));
  more('wail', on('wail', null, w => { w.addAlly(soul(400, 0)); const e = dummy(w, 430, 0); w.fireNova(true); return took(e); }));
  more('mirror', on('mirror', null, (w, log) => { dummy(w, 300, 0); w.fireLaser(); return log.laser; }));
  more('glue', on('glue', null, w => { dummy(w, 300, 0); w.fireMissiles(true); for (let i = 0; i < 90; i++) w.updateMissiles(1 / 60); return w.puddles.length; }));
  more('mark', on('mark', null, w => { dummy(w, 100, 0, { hp: 1e6 }); const e = dummy(w, -300, 0); w.fireSnipe(); return w.prey === e ? 1 : 0; }));
});

test('合体の設計図：必要なLvが1つずつ下がる', () => {
  const w = quiet({ weapons: { shot: 1, necro: 1, bolt: 2 } });
  assert.equal(w.unionable().length, 0);
  special(w, 'plan'); assert.equal(w.unionLv, 2); assert.equal(w.unionable().length, 0);
  special(w, 'plan'); assert.equal(w.unionLv, 1); assert.equal(w.unionable()[0].id, 'zap');
});

test('特別強化：復活・選択肢・引き直し・系統ポイント・最大HP', () => {
  const log = [], w = new World({ emit: t => log.push(t) });
  special(w, 'revive'); w.hp = 1; w.hurt(50);
  assert.equal(w.state, 'run'); assert.equal(w.hp, 50); assert.ok(log.includes('revive')); assert.equal(w.specials.revive, 0);
  w.inv = 0; w.hurt(500); assert.equal(w.state, 'dead');
  const v = new World();
  special(v, 'wide');
  v.apply({ type: 'weapon', id: 'nova', line: 'exact', lv: 1 });
  assert.equal(v.choices().length, 4); assert.equal(new Set(v.choices().map(c => c.id)).size, 4);
  special(v, 'wide'); assert.equal(v.choices().length, 5);
  const n = v.rerolls; special(v, 'redraw'); assert.equal(v.rerolls, n + 4);
  const pt = v.points.exact, xp = v.s.xp; special(v, 'major'); assert.equal(v.points.exact, pt + 4); assert.ok(v.ranks.exact >= 1);
  special(v, 'study'); assert.ok(Math.abs(v.s.xp - xp - 0.35) < 1e-9);
  v.hp = 10; special(v, 'cover'); assert.equal(v.maxHp, 150); assert.equal(v.hp, 150);
  v.apply({ type: 'passive', id: 'hp', line: 'defend', lv: 1 }); assert.equal(v.maxHp, 185);
});

test('系統：最初は全系統の武器が1つずつ並び、その後は伸ばしている系統が必ず混ざる', () => {
  const w = new World();
  assert.deepEqual(w.choices().map(c => c.line).sort(), Object.keys(LINES).sort());
  assert.ok(w.choices().every(c => c.type === 'weapon'));
  w.apply({ type: 'weapon', id: 'nova', line: 'exact', lv: 1 });
  assert.equal(w.main, 'exact');
  for (let i = 0; i < 100; i++) assert.ok(w.choices().some(c => c.line === 'exact'));
});

test('系統：ポイントがたまるとランクが上がり、その系統だけ強くなる', () => {
  const ups = [], w = new World({ emit: (t, a, b) => { if (t === 'rank') ups.push([a, b]); } });
  for (let i = 0; i < 5; i++) w.apply({ type: 'weapon', id: 'sentry', line: 'defend', lv: i + 1 });
  for (let i = 0; i < 4; i++) w.apply({ type: 'passive', id: 'regen', line: 'defend', lv: i + 1 });
  assert.equal(w.points.defend, 9);
  assert.deepEqual(ups, [['defend', 1], ['defend', 2]]);
  assert.equal(w.lineMul('defend'), 1.5);
  assert.equal(w.lineMul('speed'), 1);
  near(w.hit('sentry'), w.raw('sentry') * 1.5);
  const hp = w.hp; w.hurt(10); assert.equal(hp - w.hp, 7); // ランクII：ダメージ −30%
});

test('速さの武器は打/分、正確さの武器はノーミスで威力が変わる', () => {
  const w = quiet({ weapons: { shot: 1, laser: 5, snipe: 1 } });
  const type = (n, kpm) => { for (let i = 0; i < n; i++) { w.hitKey('a'); step(w, 60 / kpm); } };
  type(60, 100); const slow = w.raw('laser'); assert.ok(w.spd > 85 && w.spd < 115, w.spd);
  type(100, 250); const fast = w.raw('laser'); assert.ok(w.spd > 220 && w.spd < 270, w.spd);
  assert.ok(fast > slow * 1.2, `${slow} → ${fast}`);
  assert.equal(w.clean, 100, '正確さは100まで');
  step(w, 14); assert.ok(w.tempo < 0.1); // 手を止めると下がる
  const sharp = w.raw('snipe'); w.miss();
  assert.equal(w.clean, 50, '正確さはミスで半分');
  near(w.raw('snipe'), sharp - 50 * WEAPONS.snipe.lv[0].acc);
  // 朱筆スナイプは、ミスすると数え直し
  w.clean = 0;
  let shots = 0; w.emit = t => { if (t === 'snipe') shots++; };
  for (let i = 0; i < 60; i++) { if (i % 10 === 9) w.miss(); else w.hitKey('a'); dummy(w, 200, 0); }
  assert.equal(shots, 0);
  for (let i = 0; i < 16; i++) w.hitKey('a');
  assert.equal(shots, 1);
});

test('最終ボスを倒すとクリア、続行するとエンドレス', () => {
  const w = new World({ practice: true });
  w.wave = 5; w.spawnBoss();
  Object.assign(w.boss, { shield: 0, stage: 2 });
  w.damage(w.boss, 1e9, 'shot');
  assert.equal(w.state, 'clear');
  w.continueEndless();
  step(w, 80);
  assert.equal(w.state, 'run');
  assert.ok(w.boss);
});

test('育ち方：早熟は基礎が高く、大器晩成は攻撃力を育てるほど強い', () => {
  const at = (x, atk) => Dopa.parts(x, { ad: atk, ap: atk, any: atk, spd: 150, acc: 50, hp: 100, army: 4 }).reduce((n, p) => n + p[1], 0);
  for (const [id, d] of Object.entries(WEAPONS)) {
    const k = at(d.lv[4], 100) / at(d.lv[4], 10); // 攻撃力が10倍になったとき、威力は何倍になるか
    assert.ok({ early: k <= 1.9, steady: k >= 2.4 && k <= 3.5, late: k >= 3.9 }[d.grow], `${id} ${d.grow} ${k.toFixed(2)}`);
    for (let i = 1; i < 5; i++) {
      const [a, b] = [d.lv[i - 1], d.lv[i]], up = Object.keys(b).some(x => (['every', 'cd'].includes(x) ? b[x] < a[x] : b[x] > a[x]));
      assert.ok(up && at(b, 40) >= at(a, 40), `${id} Lv${i + 1} で強くなっていない`);
    }
  }
  for (const [id, d] of Object.entries(PASSIVES)) {
    const p = d.lv.map(Math.abs), mid = p[2] / p[4];
    for (let i = 1; i < 5; i++) assert.ok(p[i] > p[i - 1], `${id} Lv${i + 1} で弱くなっている`);
    assert.ok({ early: mid >= 0.65, steady: mid >= 0.4 && mid <= 0.62, late: mid <= 0.38 }[d.grow], `${id} ${d.grow} ${mid.toFixed(2)}`);
  }
  for (const k in LINES) for (const set of [WEAPONS, PASSIVES]) // どの系統にも3種類がそろっている
    assert.deepEqual(Object.values(set).filter(x => x.line === k).map(x => x.grow).sort(), ['early', 'late', 'steady']);
});

test('ムラ：1波の中にラッシュとひと息があり、ボスのあと敵が一段強くなる', () => {
  const seen = [], w = new World({ difficulty: 'normal', practice: true, emit: (t, a) => { if (t === 'tide') seen.push(a); } });
  const pass = () => { while (!w.boss) step(w, 0.5); };
  pass();
  assert.deepEqual(seen, ['rush', 'calm', 'flow', 'rush', 'calm']);
  const before = w.hpScale;
  Object.assign(w.boss, { shield: 0 }); w.damage(w.boss, 1e9, 'shot');
  assert.equal(w.wave, 1);
  assert.ok(w.hpScale > before * 1.25);
  assert.ok(w.feel.name !== '様子見');
});

test('2段階アップは、Lvもポイントも2つ進む', () => {
  const w = new World({ rng: () => 0 });
  w.weapons.bolt = 2; w.refresh();
  const c = w.lucky({ type: 'weapon', id: 'bolt', lv: 3, line: 'speed' });
  assert.deepEqual([c.lv, c.step], [4, 2]);
  w.apply(c);
  assert.equal(w.weapons.bolt, 4);
  assert.equal(w.points.speed, 4);
  assert.equal(w.lucky({ type: 'weapon', id: 'nova', lv: 1 }).step, undefined); // 新しく取るときは1段階
});

test('召喚：ドローンは上限まで作られて敵を倒し、ネクロマンサーは倒した敵を仲間にする', () => {
  const w = new World({ practice: true, difficulty: 'normal', rng: () => 0.1 });
  Object.assign(w, { weapons: { shot: 1, ram: 1, necro: 1 }, updateSpawns() {} });
  w.enemies = []; w.refresh();
  step(w, 4);
  assert.equal(w.count('ram'), WEAPONS.ram.lv[0].n);
  const foe = w.spawn('drone', 200, 0, { hp: 1, max: 1, age: 1 });
  step(w, 3);
  assert.ok(foe.dead && w.stats.dmg.ram > 0);
  assert.equal(w.count('necro'), 1);
  for (let i = 0; i < 20; i++) w.kill(w.spawn('drone', 300, 0, { age: 1 }), 'shot');
  assert.equal(w.count('necro'), WEAPONS.necro.lv[0].n);
  w.kill(w.spawn('gold', 300, 0, { age: 1 }), 'shot');
  step(w, 15);
  assert.equal(w.count('necro'), 0); // 時間がたつと消える
});

test('召喚：増員とランクIIで上限が増え、影武者は打鍵に合わせて撃つ', () => {
  const w = new World({ practice: true });
  Object.assign(w, { weapons: { shot: 1, ram: 5, clone: 4 }, passives: { crew: 2 }, updateSpawns() {} });
  w.enemies = []; w.refresh();
  assert.equal(w.s.allies, 4);
  step(w, 12);
  assert.equal(w.count('ram'), WEAPONS.ram.lv[4].n + 4);
  assert.equal(w.army, 1);
  w.spawn('tank', 250, 0, { hp: 1e6, max: 1e6, age: 1 });
  w.hitKey('a');
  assert.equal(w.bullets.filter(b => b.src === 'clone').length, 2);
});

test('召喚：ランクIIIで、仲間が消えるときに爆発する', () => {
  const boom = n => {
    const seen = [], w = new World({ practice: true, emit: t => seen.push(t) });
    Object.assign(w, { updateSpawns() {}, enemies: [], lineBonus: { summon: n } }); w.refresh();
    const e = w.spawn('tank', 70, 200, { hp: 1e6, max: 1e6, age: 1, spd: 0 }); // 体当たりは届かず、爆発だけが届く距離
    w.addAlly({ kind: 'soul', x: 0, y: 200, r: 11, hits: 1, life: 0.01, of: 'drone', glyph: '縺' });
    w.updateAllies(0.02);
    return [seen.includes('boom'), seen.includes('allyGone'), e.hp < 1e6, w.allies.length];
  };
  assert.deepEqual(boom(0), [false, true, false, 0]);
  assert.deepEqual(boom(15), [true, false, true, 0]);
});

test('一本槍：1つだけ残してLvを受け継ぎ、上限なしで強くなり続ける', () => {
  const w = new World({ practice: true });
  Object.assign(w, { weapons: { shot: 5, bolt: 3, orbit: 2 } }); w.refresh();
  assert.equal(w.soloGain(['bolt']), 7);
  w.goSolo(['bolt']);
  assert.deepEqual(w.weapons, { bolt: 10 });
  assert.equal(w.slots('atk'), 1);
  near(w.raw('bolt'), (WEAPONS.bolt.lv[4].dmg + WEAPONS.bolt.lv[4].ap * 10) * (1 + Dopa.SOLO_STEP * 5));
  assert.equal(w.weapon('shot').dmg, WEAPONS.shot.lv[0].dmg); // 打鍵弾を手放しても撃てる
  const other = w.pool().filter(c => c.type === 'weapon');
  assert.deepEqual(other.map(c => [c.id, c.lv]), [['bolt', 11]]);
  let last = w.raw('bolt');
  for (let i = 0; i < 30; i++) {
    const c = w.choices().find(x => x.type === 'weapon');
    assert.equal(c.id, 'bolt');
    w.apply(c);
    assert.ok(w.raw('bolt') > last); last = w.raw('bolt');
  }
  w.passives.haste = 1;
  assert.ok(w.canEvolve('bolt'));
  w.apply({ type: 'evolve', id: 'bolt', line: 'speed' });
  assert.equal(w.weapon('bolt').every, WEAPONS.bolt.evo.every);
  assert.ok(w.raw('bolt') > last);
  step(w, 5); w.hitKey('a');
});

test('一本槍：合体した2つはまとめて残せる。片方だけ残すと合体は解ける', () => {
  const w = new World(), has = () => w.specialPool().some(c => c.id === 'solo');
  assert.equal(has(), false);
  Object.assign(w, { weapons: { shot: 2, bolt: 3, necro: 3 } }); w.refresh();
  assert.equal(has(), true);
  w.apply({ type: 'union', id: 'zap' });
  w.goSolo(['bolt', 'necro']);
  assert.deepEqual(w.weapons, { bolt: 4, necro: 4 });
  assert.equal(w.slotsUsed(w.weapons), 1);
  assert.equal(w.boost('necro'), UNION_MUL);
  const v = new World(); Object.assign(v, { weapons: { shot: 2, bolt: 3, necro: 3 } }); v.apply({ type: 'union', id: 'zap' });
  v.goSolo(['bolt']);
  assert.deepEqual([v.unions, v.fused, v.boost('bolt', 5)], [{}, {}, 1]);
  step(v, 1);
});

test('一本槍：打鍵弾だけを残しても、選択肢がそろう', () => {
  const w = new World({ practice: true });
  Object.assign(w, { weapons: { shot: 1, bolt: 2 } }); w.refresh();
  w.goSolo(['shot']);
  assert.equal(w.main, null);
  for (let i = 0; i < 30; i++) {
    const list = w.choices();
    assert.equal(list.length, 3); assert.ok(list.every(Boolean)); assert.ok(list.some(c => c.id === 'shot'));
    w.apply(list.find(c => c.id === 'shot')); step(w, 0.1);
  }
});

test('力こぶ・元気百倍：お互いの伸びた分を変換し、両方持っても増え続けない', () => {
  const w = new World(), has = id => w.specialPool().some(c => c.id === id), sp = id => w.apply({ type: 'special', id, lv: 1 });
  assert.ok(!has('brawn') && !has('vigor'));
  Object.assign(w.passives, { atk: 5, hp: 4 }); w.refresh(); // 物攻+80、厚紙のおまけで物攻+12、最大HP+80
  assert.deepEqual(w.bonus, { atk: 92, hp: 80 });
  assert.ok(has('brawn') && has('vigor'));
  sp('brawn'); assert.equal(w.maxHp, 226);
  const { ad, ap } = w.st;
  sp('vigor'); assert.equal(w.maxHp, 226);
  near(w.st.ad, ad + 24); near(w.st.ap, ap + 24);
  sp('brawn'); sp('vigor');
  for (let i = 0; i < 5; i++) w.refresh();
  assert.equal(w.maxHp, 272); near(w.st.ad, ad + 48);
});

test('本棚の増設：攻撃もステータスも1枠ずつ増える。一本槍のあとはステータスだけ', () => {
  const w = new World();
  Object.assign(w, { weapons: { shot: 1, bolt: 1, laser: 1, nova: 1, ram: 1 }, passives: { atk: 1, xp: 1, hp: 1, crit: 1, crew: 1 } }); w.refresh();
  const fresh = () => ['weapon', 'passive'].map(t => w.pool().some(c => c.type === t && c.lv === 1));
  assert.deepEqual(fresh(), [false, false]);
  w.apply({ type: 'special', id: 'shelf', lv: 1 });
  assert.deepEqual(fresh(), [true, true]);
  assert.deepEqual([w.slots('atk'), w.slots('sts')], [6, 6]);
  w.goSolo(['ram']);
  assert.deepEqual([w.slots('atk'), w.slots('sts')], [1, 6]);
});

// ---------- 敵の勢い（挑発・穏便） ----------
const { MOODS, JAMS, HEAT, VS } = Dopa;
const mood = (w, id) => w.apply({ type: 'mood', id });
test('挑発は敵の量・攻撃と、経験値・攻撃力を上げ、穏便はちょうど打ち消す', () => {
  const w = quiet(), before = { ...w.mood }, { ad, ap, xp } = { ...w.st, xp: w.s.xp };
  mood(w, 'taunt'); mood(w, 'taunt');
  assert.equal(w.heat, 2);
  near(w.mood.count, 1 + HEAT.count * 2); near(w.mood.dmg, 1 + HEAT.dmg * 2); near(w.s.xp, xp * (1 + HEAT.xp * 2));
  assert.ok(w.st.ad > ad && w.st.ap > ap);
  mood(w, 'calm'); mood(w, 'calm');
  assert.deepEqual(w.mood, before); near(w.st.ad, ad); near(w.st.ap, ap); near(w.s.xp, xp);
  mood(w, 'calm');
  assert.ok(w.mood.count < 1 && w.mood.dmg < 1 && w.s.xp < xp && w.st.ad < ad);
});

test('敵の勢いには上限と下限があり、そこで候補から消える', () => {
  const w = quiet(), ids = () => w.moods().map(c => c.id).sort().join();
  assert.equal(ids(), 'calm,taunt');
  for (let i = 0; i < 20; i++) mood(w, 'taunt');
  assert.equal(w.heat, HEAT.max); assert.equal(ids(), 'calm');
  for (let i = 0; i < 20; i++) mood(w, 'calm');
  assert.equal(w.heat, HEAT.min); assert.equal(ids(), 'taunt');
  assert.ok(w.mood.count > 0 && w.mood.dmg > 0 && w.mood.xp > 0);
});

test('敵の勢いは、実際に受けるダメージにも効く', () => {
  const hurt = n => { const w = quiet({}, { practice: false }); for (let i = 0; i < Math.abs(n); i++) mood(w, n > 0 ? 'taunt' : 'calm'); const hp = w.hp; dummy(w, 5, 0, { dmg: 20 }); step(w, 0.1); return hp - w.hp; };
  const [calm, even, hot] = [hurt(-3), hurt(0), hurt(5)];
  assert.ok(calm > 0 && calm < even && even < hot, `${calm} ${even} ${hot}`);
});

// ---------- 対戦 ----------
const versus = (over = {}) => quiet(over, { versus: true, practice: false, difficulty: 'auto' });
test('ソロには、妨害と対戦用の特別強化が出ない。挑発と穏便は出る', () => {
  const w = new World(), seen = new Set();
  w.apply({ type: 'weapon', id: 'bolt', lv: 1, line: WEAPONS.bolt.line });
  for (let i = 0; i < 1500; i++) for (const c of w.choices()) seen.add(c.id);
  assert.ok(Object.keys(JAMS).every(id => !seen.has(id)));
  assert.ok(Object.keys(MOODS).every(id => seen.has(id)));
  const vsOnly = Object.keys(SPECIALS).filter(id => SPECIALS[id].vs);
  assert.deepEqual(vsOnly.sort(), ['finish', 'hide', 'lure', 'watch']);
  assert.ok(w.specialPool().every(c => !vsOnly.includes(c.id)));
  assert.ok(vsOnly.every(id => !seen.has(id)));
});

test('対戦のカードは、何を育てていても種類ごとの出やすさが変わらない', () => {
  const share = setup => {
    const w = new World({ versus: true }), n = {}; setup(w); w.refresh();
    for (let i = 0; i < 4000; i++) { const t = w.deck(1)[0].type, k = t === 'evolve' || t === 'union' ? 'weapon' : t; n[k] = (n[k] || 0) + 1; }
    return n;
  };
  const total = Object.values(VS.deck).reduce((a, b) => a + b), a = share(() => {}), b = share(w => { w.weapons.laser = 3; w.passives.atk = 4; });
  for (const k in VS.deck) for (const n of [a, b]) assert.ok(Math.abs(n[k] / 4000 - VS.deck[k] / total) < 0.04, `${k} ${n[k]}`);
});

test('ストップウォッチ：選んでいるあいだ止まり、敵はたまり、時間がたつと動き出す', () => {
  const log = [], w = new World({ versus: true, rng: () => 0.5, emit: t => log.push(t) });
  step(w, 8); w.hp = w.maxHp;
  assert.equal(w.held, SPECIALS.watch.add);
  w.specials.watch = 5; w.held = w.holdMax;
  const e = w.enemies[0], at = [e.x, e.y], t = w.t, n = w.enemies.length;
  w.choosing = true; step(w, w.holdMax - 0.2);
  assert.deepEqual([e.x, e.y], at); near(w.t, t); assert.ok(w.enemies.length > n);
  assert.ok(!log.includes('thaw'));
  step(w, 1);
  assert.ok(log.includes('thaw') && w.held === 0 && w.t > t);
  assert.ok(e.x !== at[0] || e.y !== at[1]);
  w.choosing = false; step(w, 2);
  near(w.held, 2 * VS.rewind);
  w.apply({ type: 'special', id: 'watch', lv: 6 });
  assert.equal(w.holdMax, SPECIALS.watch.add * 6);
});

test('止まっていても、敵は限界より多くはたまらない', () => {
  const w = new World({ versus: true }); w.choosing = true; w.held = 1e9;
  for (let i = 0; i < 40; i++) { w.incoming('g1', '#48f', Array.from({ length: 60 }, () => ['drone', 0])); step(w, 2); }
  assert.ok(w.enemies.length <= VS.cap + 2 && w.enemies.length > VS.cap * 0.9, w.enemies.length);
  assert.ok(w.inbox.length <= VS.cap);
});

test('届いた敵は送り主の色で出て、倒しても送り返さない。自然に出た敵は送られる', () => {
  const sent = [], w = versus(); w.emit = (t, ...a) => t === 'send' && sent.push(a[0]);
  w.incoming('g2', '#48f', [['weaver', 0], ['tank', 1], ['unknown', 0]]); step(w, 0.6);
  const got = w.enemies.filter(e => e.from === 'g2');
  assert.deepEqual(got.map(e => [e.kind, e.color, e.big]), [['weaver', '#48f', false], ['tank', '#48f', true]]);
  for (const e of got) w.damage(e, 1e9);
  assert.deepEqual(sent, []);
  w.damage(w.spawn('drone', 300, 0, {}), 1e9);
  assert.deepEqual(sent, ['drone']);
});

test('やられると10秒待ち、そのあいだは何も届かず、満タンで戻る', () => {
  const log = [], w = versus(); w.emit = (t, a) => log.push([t, a]);
  w.incoming('g3', '#4f8', [['drone', 0], ['drone', 0]]); step(w, 0.3);
  w.hurt(1e6, { from: 'g3' });
  assert.equal(w.state, 'down'); assert.equal(w.stats.deaths, 1);
  assert.deepEqual(log.find(x => x[0] === 'down'), ['down', 'g3']);
  w.incoming('g3', '#4f8', [['drone', 0]]);
  assert.equal(VS.down, 10);
  step(w, VS.down - 0.2);
  assert.deepEqual([w.state, w.enemies.length, w.inbox.length], ['down', 0, 0]);
  step(w, 0.4);
  assert.equal(w.state, 'run'); assert.equal(w.hp, w.maxHp);
  w.hurt(1e6, {}); assert.equal(w.state, 'run'); // 戻った直後は無敵
});

test('倒された人の経験値は、レベルいくつ分かで入る', () => {
  const w = versus(), lv = w.level;
  w.gift(2); assert.ok(w.level + w.pendingLevels >= lv + 2, `${w.level} ${w.pendingLevels}`);
});
