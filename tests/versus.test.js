// 対戦のルール（送る相手・経験値・順位・文章の受け渡し・コンピューター）のテスト
const { test } = require('node:test'), assert = require('node:assert/strict');
const { run } = require('./load.js');
run('js/data.js'); run('js/versus.js');
const V = Dopa.Versus;
const seeded = s => () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
const P = (id, o = {}) => ({ id, gone: false, down: false, score: 0, hp: 100, max: 100, level: 1, kos: 0, ref: 110, hide: 0, lure: 0, ...o });

test('pickTargetは自分・gone・downを除外し、誰もいないとnull', () => {
  const rng = seeded(1);
  const id = V.pickTarget([P('a'), P('b', {gone:true}), P('c', {down:true})], 'a', {}, rng);
  assert.notStrictEqual(id, 'a'); assert.notStrictEqual(id, 'b'); assert.notStrictEqual(id, 'c');
  assert.strictEqual(V.pickTarget([P('a', {gone:true})], 'a', {}, rng), null);
});

test('hideは選ばれにくく、lureは選ばれやすい', () => {
  const rng1 = seeded(2), rng2 = seeded(3);
  const players = [P('a'), P('b', {hide:1}), P('c', {lure:1})];
  const base = Array.from({length:4000}, () => V.pickTarget([P('a'), P('b'), P('c')], 'a', {}, rng1)).filter(Boolean);
  const mod = Array.from({length:4000}, () => V.pickTarget(players, 'a', {}, rng2)).filter(Boolean);
  const cnt = id => mod.filter(x=>x===id).length;
  assert(cnt('b') < base.filter(x=>'b'===x).length * 0.8);
  assert(cnt('c') > base.filter(x=>'c'===x).length * 1.2);
});

test('finishは低HPプレイヤーを多く選ぶ', () => {
  const rng = seeded(4);
  const players = [P('a'), P('b', {hp:20}), P('c', {hp:100})];
  const base = Array.from({length:4000}, () => V.pickTarget(players, 'a', {}, rng)).filter(Boolean);
  const fin = Array.from({length:4000}, () => V.pickTarget(players, 'a', {finish:1}, rng)).filter(Boolean);
  const cnt = id => fin.filter(x=>x===id).length;
  assert(cnt('b') > base.filter(x=>'b'===x).length);
});

test('foeChanceは期待通り', () => {
  assert.strictEqual(V.foeChance(110,110), 1);
  const v = V.foeChance(400,100);
  assert(v > 0.2 && v < 0.5);
  assert.strictEqual(V.foeChance(100,400), 1);
  assert(V.foeChance(0,100) > 0 && V.foeChance(0,100) <= 1);
  assert(V.foeChance(NaN,100) > 0 && V.foeChance(NaN,100) <= 1);
});

test('koLevelsは正しく増加し上限がある', () => {
  assert.strictEqual(V.koLevels(8,true), 2.7);
  assert.strictEqual(V.koLevels(8,false), 1.35);
  assert.strictEqual(V.koLevels(0,true), 0.9);
  assert.strictEqual(V.koLevels(0,false), 0.45);
  assert.strictEqual(V.koLevels(50,true), V.koLevels(8,true));
});

test('drunkPower・darkPowerは範囲内', () => {
  assert.strictEqual(V.drunkPower(100,100), 0.35);
  assert(V.drunkPower(200,100) > 0.35);
  assert(V.drunkPower(100,200) < 0.35);
  assert(V.drunkPower(100,100) >= 0.2 && V.drunkPower(100,100) <= 1);
  assert.strictEqual(V.darkPower(0), 0.35);
  assert.strictEqual(V.darkPower(100), 1);
  assert(V.darkPower(50) > 0.35 && V.darkPower(50) < 1);
});

test('standingsはスコア順・順位・goneを考慮', () => {
  const players = [P('a', {score:30}), P('b', {score:30}), P('c', {score:20}), P('d', {score:50, gone:true})];
  const copy = JSON.parse(JSON.stringify(players));
  const res = V.standings(players);
  assert.deepStrictEqual(res.map(p => [p.id, p.rank]), [['a', 1], ['b', 1], ['c', 3], ['d', 4]]);
  assert.deepStrictEqual(players, copy);
});

test('pack/unpackはJSONで丸ごと戻る', () => {
  const item = { phrase:{units:[{s:'雨',r:'あめ',kanji:true},{s:'が',r:'が',kanji:false},{s:'、',r:'',kanji:false}]}, ascii:false, first:true, end:true };
  const packed = V.pack([item])[0];
  const unpacked = V.unpack([packed])[0];
  assert.strictEqual(unpacked.phrase.r, 'あめが');
  assert.deepStrictEqual(unpacked.phrase.units.map(u=>({s:u.s, r:u.r, kanji:u.kanji, from:u.from, to:u.to})), [
    {s:'雨',r:'あめ',kanji:true,from:0,to:2},
    {s:'が',r:'が',kanji:false,from:2,to:3},
    {s:'、',r:'',kanji:false,from:3,to:3}
  ]);
  assert.strictEqual(unpacked.ascii,false); assert.strictEqual(unpacked.first,true); assert.strictEqual(unpacked.end,true);
});

test('unpackは不正入力で例外', () => {
  const bad = [null, [], 'x', [1], [[0, [[1,2,3]]]], [[0, [['、','',0]]]], Array.from({length:5001},()=>[0,['あ']])];
  bad.forEach(v=>assert.throws(()=>V.unpack(v), /bad text/));
});

test('Cpuは5分で数値が有限、スコア・レベル上昇、hpはmax以下', () => {
  const msgs = [], seen = new Set();
  const send = (to, msg) => msgs.push({ to, msg });
  const c1 = new V.Cpu({id:'x',skill:0.5}); const c2 = new V.Cpu({id:'y',skill:0.5});
  const players=[c1.p,c2.p];
  for(let t=0;t<5*60;t+=0.25){
    for (const [me, you] of [[c1, c2], [c2, c1]]) { me.step(0.25, players, send); for (const { to, msg } of msgs.splice(0)) { seen.add(msg.t); assert.ok(to === null || to === you.p.id); you.receive(me.p.id, msg); } }
  }
  [c1,c2].forEach(c=>{Object.values(c.p).filter(v => typeof v === 'number').forEach(v => assert.ok(Number.isFinite(v)));assert.ok(c.p.score>1000);assert.ok(c.p.level>1);assert.ok(c.p.hp<=c.p.max);});
  seen.forEach(t => assert.ok(['foes', 'ko', 'jam', 'got'].includes(t)));
  assert.ok(seen.has('foes'));
});

test('Cpuがdown中は受信しない、復帰後hpはmax', () => {
  const c = new V.Cpu({id:'z',skill:0.5});
  c.p.down=true; c.downT=10;
  const before = c.foes;
  c.receive('x', { t: 'foes', list: [['drone', 0], ['tank', 0]] });
  assert.strictEqual(c.foes, before);
  c.step(10.1,[c.p],()=>{});
  assert.strictEqual(c.p.down,false); assert.strictEqual(c.p.hp,c.p.max);
});
