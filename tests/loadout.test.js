// デバッグモードの「持ちものの付け外しと取り消し」のテスト。実行: node --test "tests/*.test.js"
const { test } = require('node:test'), assert = require('node:assert/strict');
const { run } = require('./load.js');
['js/data.js', 'js/world.js', 'js/loadout.js'].forEach(run);
const { World, Loadout: L, WEAPONS, PASSIVES, SPECIALS, UNIONS, LINES, HEAT, MAX_LV, REROLLS } = Dopa;
const make = opt => new World({ practice: true, difficulty: 'normal', ...opt });
const step = (w, sec) => { for (let i = 0; i < sec * 60; i++) w.step(1 / 60); };
const ALL = [...Object.keys(WEAPONS), ...Object.keys(PASSIVES), ...Object.keys(UNIONS), ...Object.keys(SPECIALS), 'heat', 'mirrors'];
// 合体と武器のつじつまが合っているか
function sound(w) {
  const pairs = Object.keys(w.unions).flatMap(u => { const [a, b] = UNIONS[u].of; return [[a, b], [b, a]]; });
  assert.deepEqual(Object.entries(w.fused).sort(), pairs.sort());
  for (const [a] of pairs) assert.ok(w.weapons[a] > 0, a);
  for (const id in w.evolved) assert.ok(w.weapons[id] >= MAX_LV && LINES[w.evolved[id]], id);
  assert.ok(w.weapons.shot || w.solo);
  assert.ok(w.hp > 0 && w.hp <= w.maxHp && w.rerolls >= 0 && w.held >= 0 && w.held <= w.holdMax);
}

test('どのアイテムも、選んだ段にちょうどなり、0でなくなる', () => {
  for (const vs of [false, true]) for (const id of ALL) {
    const w = make({ versus: vs });
    L.set(w, 'bolt', 2); // 一本槍で残す相手
    const free = L.steps(id);
    for (const v of [...free, ...[...free].reverse()]) { L.set(w, id, v); assert.equal(L.at(w, id), v, `${id} → ${v}`); sound(w); }
    step(w, 0.5);
  }
});

test('手放すと、はじめから持っていなかったのと同じ強さになる', () => {
  for (const id of ALL) {
    if (id === 'shot' || id === 'solo' || UNIONS[id]) continue;
    const w = make(), s = JSON.stringify(w.s), hp = w.maxHp, max = L.steps(id).at(-1);
    L.set(w, id, max); L.set(w, id, 0);
    assert.equal(JSON.stringify(w.s), s, id);
    assert.deepEqual([w.maxHp, w.rerolls, w.lineBonus], [hp, REROLLS, {}], id);
  }
});

test('合体は、足りない武器を持たせてから組み、別の組に変えられる', () => {
  const w = make();
  L.set(w, 'zap', 1); // ネクロマンサー＋連鎖変換
  assert.deepEqual([w.weapons.necro, w.weapons.bolt], [3, 3]);
  const other = Object.keys(UNIONS).find(u => u !== 'zap' && UNIONS[u].of.includes('necro'));
  L.set(w, other, 1);
  assert.deepEqual(Object.keys(w.unions), [other]); sound(w);
  L.set(w, 'necro', 0); // 片方を手放すと、合体もとける
  assert.deepEqual([w.unions, w.fused], [{}, {}]);
  assert.ok(UNIONS[other].of.filter(x => x !== 'necro').every(x => w.weapons[x] === 3));
});

test('打鍵弾は手放せず、進化を押すたびに系統が変わる', () => {
  const w = make(), seen = new Set();
  L.set(w, 'shot', 0); assert.equal(w.weapons.shot, 1);
  for (const _ of Object.keys(LINES)) { L.set(w, 'shot', MAX_LV + 1); seen.add(w.evolved.shot); }
  assert.equal(seen.size, Object.keys(LINES).length);
  L.set(w, 'shot', 2); assert.deepEqual([w.weapons.shot, w.evolved], [2, {}]);
});

test('一本槍のあいだは、5を押すたびに上がり、やめると5に戻る', () => {
  const w = make();
  L.set(w, 'laser', 5); L.set(w, 'solo', 1);
  assert.deepEqual(Object.keys(w.weapons), ['laser']);
  const lv = w.weapons.laser; L.set(w, 'laser', 5); L.set(w, 'laser', 5);
  assert.equal(w.weapons.laser, lv + 2);
  L.set(w, 'solo', 0); assert.equal(w.weapons.laser, MAX_LV);
});

test('取り消しとやり直しで、持ちものがそのまま行き来する', () => {
  for (const vs of [false, true]) {
    const w = make({ versus: vs }), h = new L.History(), states = [];
    const acts = [w => L.set(w, 'necro', 4), w => L.set(w, 'zap', 1), w => L.set(w, 'redraw', 2), w => L.set(w, 'hp', 5), w => L.build(w, 'exact'), w => L.set(w, 'solo', 1), w => L.set(w, 'heat', HEAT.max), w => L.empty(w), w => L.set(w, 'major', 2), w => w.apply({ type: 'weapon', id: 'nova', lv: 1 })];
    const look = () => JSON.stringify([L.take(w), w.rerolls, w.maxHp, w.s]);
    for (const a of acts) { states.push(look()); h.save(w); a(w); sound(w); }
    const last = look();
    assert.equal(h.redo(w), false);
    for (const s of [...states].reverse()) { assert.ok(h.undo(w)); assert.equal(look(), s); sound(w); }
    assert.equal(h.undo(w), false);
    for (const s of [...states.slice(1), last]) { assert.ok(h.redo(w)); assert.equal(look(), s); }
    assert.equal(h.redo(w), false);
    h.undo(w); h.save(w); L.set(w, 'crit', 1); // 取り消したあとに変えたら、やり直しは消える
    assert.equal(h.redo(w), false);
    step(w, 1);
  }
});

test('何も変わらない操作は、取り消しの回数に数えない', () => {
  const w = make(), h = new L.History();
  h.save(w); L.set(w, 'laser', 2);
  for (let i = 0; i < 3; i++) { h.save(w); L.set(w, 'laser', 2); }
  assert.ok(h.undo(w)); assert.equal(w.weapons.laser, undefined);
  assert.equal(h.undo(w), false);
});

test('系統をそろえた完成形は、進化ずみ・全系統で組める', () => {
  for (const line in LINES) {
    const w = make(); L.set(w, 'zap', 1); L.build(w, line); sound(w);
    assert.equal(w.main, line); assert.ok(w.ranks[line] >= 3, line);
    assert.equal(Object.keys(w.evolved).length, Object.keys(w.weapons).length);
    assert.equal(w.hp, w.maxHp); step(w, 1);
  }
});
