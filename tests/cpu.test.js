// 対戦のCPU（強さ・性格・CPUだけの部屋）のテスト。実行: node --test "tests/*.test.js"
const { test } = require('node:test'), assert = require('node:assert/strict');
const { run } = require('./load.js');
run('js/data.js'); run('js/versus.js'); run('js/room.js');
const { Versus: V, Room, VS, CPUS } = Dopa;
const items = [[0, ['あ', 'い']]], LEVELS = ['auto', 'weak', 'normal', 'strong'];
const human = over => ({ id: 'h', cpu: false, gone: false, down: false, score: 0, hp: 100, max: 100, kos: 0, ref: 110, hide: 0, lure: 0, ...over });
const on = log => new Proxy({}, { get: (_, k) => (...a) => { log?.push([k, ...a]); } });
const solo = (n = 3, log) => { const r = Room.local({ name: 'わたし', on: on(log) }); for (let i = 0; i < n; i++) r.addCpu(); return r; };
// 人のスコアが毎秒 rate 点ずつ増えるとき、CPUが5分で取る点の平均
function mean(opt, rate = 100, n = 20) {
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const c = new V.Cpu({ id: 'c1', ...opt }), h = human({ score: 0 });
    for (let t = 0; t < 300; t += 0.25) { h.score += rate * 0.25; c.step(0.25, [h, c.p], () => {}); }
    assert.ok(Object.values(c.p).filter(v => typeof v === 'number').every(Number.isFinite));
    sum += c.p.score;
  }
  return sum / n;
}

test('性格は7種類で名前が重ならず、強さの4段階には幅がある', () => {
  assert.equal(new Set(CPUS.map(c => c.name)).size, 7);
  for (const c of CPUS) {
    assert.ok(c.name && c.note);
    for (const k of ['pace', 'miss', 'jam', 'kill', 'tough', 'hide']) assert.ok(Number.isFinite(c[k]) && c[k] >= 0, `${c.name} ${k}`);
    assert.ok(c.tough > 0 && c.jam < 1);
  }
  assert.deepEqual(Object.keys(VS.cpu), LEVELS);
  for (const [label, lo, hi] of Object.values(VS.cpu)) assert.ok(label && lo < hi);
});

test('CPUは7人まで入り、全員ちがう性格になる', () => {
  const r = solo(9), names = r.players.slice(1).map(p => p.name);
  assert.equal(r.players.length, 8);
  assert.deepEqual([...names].sort(), CPUS.map(c => c.name).sort());
  const id = r.players[3].id, name = r.players[3].name;
  r.kick(id); r.addCpu();
  assert.equal(r.players.at(-1).name, name); // 空いた席には、いない人が来る
});

test('選んだ強さと性格で始まる', () => {
  for (const k of LEVELS) {
    const r = solo(); r.setOpts({ min: 3, cpu: k });
    assert.ok(r.start(items, {}));
    assert.equal(r.cpus.size, 3);
    for (const c of r.cpus.values()) {
      assert.ok(c.skill >= VS.cpu[k][1] && c.skill <= VS.cpu[k][2]);
      assert.equal(c.auto, k === 'auto');
      assert.equal(c.style.name, c.p.name);
    }
  }
});

test('強いほど高いスコアになる', () => {
  const [a, b, c] = ['weak', 'normal', 'strong'].map(k => mean({ skill: (VS.cpu[k][1] + VS.cpu[k][2]) / 2 }));
  assert.ok(a * 1.3 < b && b * 1.3 < c, `${a} ${b} ${c}`);
});

test('おまかせは、人のスコアについてくる', () => {
  const [low, high] = [60, 240].map(rate => mean({ skill: 0.15, auto: true }, rate) / (rate * 300));
  for (const r of [low, high]) assert.ok(r > 0.5 && r < 1.2, `${low} ${high}`);
  const c = new V.Cpu({ id: 'c1', auto: true }); // 人がいなくなっても動き続ける
  for (let i = 0; i < 400; i++) c.step(0.25, [human({ gone: true }), c.p], () => {});
  assert.ok(Number.isFinite(c.p.score) && c.p.score > 0);
});

test('CPUだけの部屋で、通信なしに最後まで進み、もう一戦できる', () => {
  const log = [], r = solo(3, log);
  r.setOpts({ min: 3, cpu: 'strong' });
  for (let game = 1; game <= 2; game++) {
    assert.ok(r.start(items, {})); r.go();
    for (let t = 0; t < 185; t += 0.25) r.tick(0.25);
    assert.equal(r.phase, 'end');
    const ends = log.filter(x => x[0] === 'end');
    assert.equal(ends.length, game); assert.equal(ends.at(-1)[1].length, 4);
    r.backToLobby(); assert.equal(r.phase, 'lobby'); assert.equal(r.players.length, 4);
  }
  for (let t = 0; t < 120; t += 0.25) r.tick(0.25); // 待合室で放っておいても切れない
  assert.ok(!log.some(x => x[0] === 'closed'));
  r.leave();
});
