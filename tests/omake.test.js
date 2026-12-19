// 対戦の「おまけの妨害」のテスト。実行: node --test "tests/*.test.js"
const { test } = require('node:test'), assert = require('node:assert/strict');
const { run } = require('./load.js');
['js/data.js', 'js/world.js', 'js/versus.js'].forEach(run);
const { World, Versus, JAMS, VS } = Dopa;
const IDS = Object.keys(JAMS), AID = /^(heal|gauge|score)$/;

test('妨害だけのカードはなく、強化のカードに決めた割合で付く', () => {
  const w = new World({ versus: true }), seen = {};
  let cards = 0, jams = 0;
  for (let i = 0; i < 2500; i++) for (const c of [...w.choices(), ...w.openChest().offer]) {
    assert.notEqual(c.type, 'jam');
    if (AID.test(c.type)) { assert.equal(c.jam, undefined); continue; }
    cards++;
    if (c.jam) { jams++; seen[c.jam] = (seen[c.jam] || 0) + 1; }
  }
  assert.ok(Math.abs(jams / cards - w.omake) < 0.03, `${jams / cards}`);
  assert.deepEqual(Object.keys(seen).sort(), [...IDS].sort());
  for (const id of IDS) assert.ok(Math.abs(seen[id] / jams - 1 / IDS.length) < 0.03, id); // どれも同じ出やすさ
});

test('相手が多いほど付きにくくなり、届く量が増えすぎない', () => {
  const rate = rivals => new World({ versus: true, rivals }).omake;
  assert.equal(rate(1), VS.omake); assert.equal(rate(3), VS.omake);
  assert.ok(rate(7) < rate(4) && rate(4) < rate(3));
  assert.ok(Math.abs(rate(7) * 7 - VS.omake * 3) < 1e-9);
});

test('ひとりのときは付かない', () => {
  const w = new World();
  for (let i = 0; i < 500; i++) assert.ok([...w.choices(), ...w.openChest().offer].every(c => !c.jam && c.type !== 'jam'));
});

test('取ると、強化と妨害の両方が1回ずつ効く', () => {
  const log = [], w = new World({ versus: true, emit: (type, id) => { if (type === 'jam') log.push(id); } });
  w.apply({ type: 'passive', id: 'atk', lv: 1, jam: 'dark' });
  assert.equal(w.passives.atk, 1); assert.deepEqual(log, ['dark']); assert.equal(w.mirrors, 0);
  w.apply({ type: 'weapon', id: 'laser', lv: 1, jam: 'mirror' }); // リフレクターは、自分が持つ
  assert.equal(w.weapons.laser, 1); assert.equal(w.mirrors, 1); assert.deepEqual(log, ['dark']);
  w.apply({ type: 'weapon', id: 'laser', lv: 2 });
  assert.deepEqual(log, ['dark']);
});

test('妨害の強さは、いつでも半分より上で、打ち方で変わる', () => {
  for (const id of IDS) for (const spd of [0, 100, 600]) for (const clean of [0, 50, 100]) for (const mine of [0, 100, 600]) {
    const k = Versus.jamPower(id, { spd, clean }, mine);
    assert.ok(k > 0.5 && k <= 1, `${id} ${spd} ${clean} ${mine} ${k}`);
  }
  const k = (id, spd, clean, mine = 100) => Versus.jamPower(id, { spd, clean }, mine);
  assert.ok(k('drunk', 130, 0) > k('drunk', 100, 0) && k('drunk', 100, 0) > k('drunk', 100, 0, 130));
  assert.ok(k('dark', 100, 100) > k('dark', 100, 50) && k('dark', 100, 50) > k('dark', 100, 0));
  assert.equal(k('flip', 0, 0), 1);
});
