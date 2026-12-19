// デバッグモードの「状態の保存と復元」のテスト。実行: node --test "tests/*.test.js"
const { test } = require('node:test'), assert = require('node:assert/strict');
const { run } = require('./load.js');
['js/data.js', 'js/world.js', 'js/snapshot.js'].forEach(run);
const { World, Snapshot, UNIONS, WEAPONS } = Dopa;
const copy = s => JSON.parse(JSON.stringify(s));
const step = (w, sec) => { for (let i = 0; i < sec * 60; i++) w.step(1 / 60); };
// 途中まで遊んで、いろいろ持っている World
function played(opt = {}) {
  const w = new World({ practice: true, difficulty: 'normal', ...opt });
  for (const [type, id, lv] of [['weapon', 'bolt', 5], ['weapon', 'necro', 3], ['passive', WEAPONS.bolt.pair, 2], ['passive', 'hp', 3], ['special', 'shelf', 1], ['special', 'major', 1], ['mood', 'taunt', 1]]) for (let i = 0; i < lv; i++) w.apply({ type, id, lv: i + 1, line: 'speed' });
  w.apply({ type: 'evolve', id: 'bolt', line: WEAPONS.bolt.line });
  w.apply({ type: 'union', id: 'zap' });
  Object.assign(w, { wave: 2, waveT: 20, t: 200, level: 12, hp: 70 }); w.planWave(); w.refresh();
  for (let i = 0; i < 120; i++) { w.hitKey('a'); step(w, 0.1); }
  w.enlarge(w.spawn('tank', 300, 40)); w.spawnBoss(); Object.assign(w.boss, { shield: 2, hp: w.boss.max / 2 });
  return w;
}

test('保存して戻すと、同じ強さ・同じ敵・同じ進み具合になる', () => {
  const a = played(), s = copy(Snapshot.take(a)), b = Snapshot.put(new World({ practice: true, difficulty: 'normal' }), s);
  for (const k of ['wave', 'level', 'heat', 'rerolls', 'combo', 'pendingLevels', 'solo', 'maxHp', 'main']) assert.equal(b[k], a[k], k);
  for (const k of ['weapons', 'passives', 'specials', 'evolved', 'fused', 'unions', 'lineBonus', 'points', 'ranks', 'mood']) assert.deepEqual(b[k], a[k], k);
  for (const k of ['t', 'waveT', 'hp', 'refKpm']) assert.ok(Math.abs(b[k] - a[k]) < 0.01, k);
  assert.ok(Math.abs(b.st.ad - a.st.ad) < 0.1);
  assert.equal(b.stats.score, a.stats.score);
  assert.deepEqual([b.feel.name, b.tide[1]], [a.feel.name, a.tides.findLast(t => a.waveT >= t[0])[1]]);
  const foes = w => w.enemies.filter(e => !e.boss && !e.dead && e.kind !== 'shot').map(e => e.kind).join();
  assert.equal(foes(b), foes(a));
  assert.ok(b.enemies.some(e => e.kind === 'tank' && e.big));
  assert.equal(b.boss.shield, 2); assert.ok(Math.abs(b.boss.hp / b.boss.max - 0.5) < 0.01);
  for (let i = 0; i < 100; i++) { b.hitKey('a'); step(b, 0.1); } // そのまま続けて遊べる
  assert.ok([b.hp, b.xp, b.stats.score].every(Number.isFinite));
  assert.deepEqual(copy(Snapshot.take(Snapshot.put(new World(), s))).weapons, s.weapons);
});

test('対戦の状態では、届いた敵の色も戻る', () => {
  const a = new World({ versus: true }); a.incoming('c2', '#ffd23a', [['weaver', 0]]); step(a, 0.2);
  const b = Snapshot.put(new World({ versus: true }), copy(Snapshot.take(a))), e = b.enemies.find(x => x.from);
  assert.deepEqual([e.from, e.color, e.kind], ['c2', '#ffd23a', 'weaver']);
  assert.ok(b.endless);
});

test('なくなったアイテムや敵、こわれた値が混ざっていても落ちない', () => {
  const s = copy(Snapshot.take(played()));
  Object.assign(s.weapons, { oldgun: 3, __proto__x: 1, laser: 'x' }); s.passives.gone = 2; s.specials.constructor = 1; s.evolved = { bolt: 'nowhere', laser: 'speed' }; s.unions = ['zap', 'nothing', 5];
  s.n.level = null; s.feel = 'ない波'; s.tides = [1, null]; s.foes.push(['ghost', 1, 1, 1, 0], null, ['drone', 'x', 0, 1, 0], ['boss', 0, 0, 1, 0]); s.boss = { hp: 'x' };
  const w = Snapshot.put(new World(), s);
  assert.deepEqual(Object.keys(w.weapons).sort(), ['bolt', 'necro', 'shot']);
  assert.ok(!('gone' in w.passives)); assert.deepEqual(w.evolved, {}); assert.deepEqual(Object.keys(w.unions), ['zap']);
  assert.equal(w.fused.bolt, UNIONS.zap.of.find(x => x !== 'bolt'));
  step(w, 3); assert.ok(Number.isFinite(w.hp));
  step(Snapshot.put(new World(), { v: 1, n: {} }), 3); // ほとんど空でも始められる
});

test('貼り付けた報告の中から、状態の部分だけを読み取る', () => {
  const s = Snapshot.take(played()), text = `【報告】\n気づいたこと：読みにくい\n状態コード：\n${JSON.stringify(s)}\n`;
  assert.deepEqual(Snapshot.parse(text), copy(s));
  for (const bad of ['', null, 'なにもない', '{', '}{', '{"v":2,"n":{}}', '{"v":1}', '{こわれた}']) assert.equal(Snapshot.parse(bad), null);
});
