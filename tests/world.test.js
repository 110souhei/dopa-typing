// ルール部分のテスト。実行: node --test "tests/*.test.js"
const test = require('node:test'), assert = require('node:assert/strict');
const { run } = require('./load.js');
['js/data.js', 'js/world.js'].forEach(run);
const { World, WEAPONS, PASSIVES, LINES, MAX_LV } = Dopa;
const step = (w, sec) => { for (let i = 0; i < sec * 60; i++) w.step(1 / 60); };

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
  for (let i = 0; i < 90; i++) { const c = w.choices(); assert.equal(c.length, 3); assert.equal(new Set(c.map(x => x.id)).size, 3); w.apply(c[0]); }
  assert.ok(w.openChest().length >= 1);
});

test('系統：最初は3系統の武器が並び、その後は伸ばしている系統が必ず混ざる', () => {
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
  assert.ok(w.lineMul('speed') < 1);
  const hp = w.hp; w.hurt(10); assert.equal(hp - w.hp, 7); // ランクII：ダメージ −30%
});

test('速さは打つ速さ、正確さはノーミスで威力が変わる', () => {
  const w = new World({ difficulty: 'normal', practice: true });
  const type = (n, kpm) => { for (let i = 0; i < n; i++) { w.hitKey('a'); step(w, 60 / kpm); } };
  type(60, 100); const slow = w.lineMul('speed');
  type(60, 250); const fast = w.lineMul('speed');
  assert.ok(fast > slow * 1.2, `${slow} → ${fast}`);
  step(w, 8); assert.ok(w.tempo < 0.1);
  const focused = w.lineMul('exact');
  w.miss();
  assert.ok(w.lineMul('exact') < focused * 0.7);
  // 朱筆スナイプは、ミスすると数え直し
  w.weapons.snipe = 1; w.refresh(); w.clean = 0;
  let shots = 0; w.emit = t => { if (t === 'snipe') shots++; };
  for (let i = 0; i < 60; i++) { if (i % 10 === 9) w.miss(); else w.hitKey('a'); w.spawn('tank', 200, 0, { age: 1 }); }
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

test('育ち方：グラフの形が「早熟・堅実・大器晩成」の名前どおり', () => {
  for (const [id, d] of [...Object.entries(WEAPONS), ...Object.entries(PASSIVES)]) {
    const p = d.lv.map(x => (d.power ? d.power(x) : Math.abs(x))), mid = p[2] / p[4];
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
