// 対戦の部屋（入室・中継・時間切れ・降参・切断）のテスト。通信は、つなぐふりをする部品に差しかえる
const { test } = require('node:test'), assert = require('node:assert/strict');
const { run } = require('./load.js');
run('js/data.js'); run('js/versus.js'); run('js/room.js');
const { Room } = Dopa;

// 送ったものは、本物と同じく JSON を通して届く
function fakeNet() {
  const guests = new Map(); let H = null, n = 0;
  const copy = m => JSON.parse(JSON.stringify(m));
  return {
    guests,
    async host(h) { H = h; return { code: 'AAAAA', send: (id, m) => guests.get(id)?.onMessage(copy(m)), all: (m, x) => guests.forEach((g, id) => id !== x && g.onMessage(copy(m))), drop: id => { const g = guests.get(id); guests.delete(id); g?.onClose(); }, close() {} }; },
    async join(code, h) { if (!H) throw new Error('notfound'); const id = `g${++n}`; guests.set(id, h); return { send: m => guests.has(id) && H.onMessage(id, copy(m)), close() { if (guests.delete(id)) H.onLeave(id); } }; },
  };
}
const ears = () => { const log = []; return { log, on: new Proxy({}, { get: (_, k) => (...a) => { log.push([k, ...a]); } }) }; };
const items = [[0, ['あ', 'い']]];
async function party(names = ['のり', 'まき']) {
  const net = fakeNet(), host = ears(), h = await Room.open({ name: 'たろう', on: host.on }, net), gs = [];
  for (const name of names) { const e = ears(); gs.push({ ...e, r: await Room.enter('AAAAA', { name, on: e.on }, net) }); }
  return { net, h, host, gs };
}
const has = (log, k) => log.filter(x => x[0] === k);

test('入室すると、全員に同じ一覧と別々の色が配られる', async () => {
  const { h, gs } = await party();
  assert.deepEqual(h.players.map(p => p.name), ['たろう', 'のり', 'まき']);
  assert.equal(new Set(h.players.map(p => p.color)).size, 3);
  assert.deepEqual(gs[1].r.players.map(p => [p.id, p.name, p.color]), h.players.map(p => [p.id, p.name, p.color]));
  assert.equal(gs[1].r.mine.name, 'まき');
});
test('8人を超えると入れず、対戦中も入れない', async () => {
  const { net, h } = await party([]);
  for (let i = 0; i < 9; i++) h.addCpu();
  assert.equal(h.players.length, 8);
  await assert.rejects(Room.enter('AAAAA', { name: 'x', on: ears().on }, net), /full/);
  assert.ok(h.start(items, {}));
  await assert.rejects(Room.enter('AAAAA', { name: 'x', on: ears().on }, net), /playing/);
});
test('できごとは、宛先の人だけか、自分以外の全員に届く', async () => {
  const { h, host, gs } = await party();
  h.start(items, {}); const [a, b] = gs;
  a.r.send(b.r.me, { t: 'foes', list: [['drone', 0]] });
  a.r.send(null, { t: 'jam', id: 'drunk', spd: 200, clean: 50 });
  h.send(a.r.me, { t: 'got', name: '筆圧' });
  assert.deepEqual(has(b.log, 'event').map(x => [x[1], x[2].t]), [[a.r.me, 'foes'], [a.r.me, 'jam']]);
  assert.deepEqual(has(host.log, 'event').map(x => x[2].t), ['jam']);
  assert.deepEqual(has(a.log, 'event').map(x => [x[1], x[2].t]), [['h', 'got']]);
});
test('おかしなデータは、はじくか直す', async () => {
  const { h, host, gs } = await party(['<b>とても長い名前をつけた人</b>']);
  assert.ok([...h.players[1].name].length <= 10);
  h.start(items, {}); const g = gs[0].r;
  g.send(null, { t: 'foes', list: [['boss', 0], ['__proto__', 0], 'x', ['tank', 5]] });
  g.send(null, { t: 'jam', id: 'constructor' }); g.send(null, { t: 'evil' }); g.send(null, null);
  g.link.send({ t: 'stat', s: { score: 'NaN', hp: -5, level: 1e99, clean: 500 } }); g.link.send('x'); g.link.send(null);
  assert.deepEqual(has(host.log, 'event').map(x => x[2]), [{ t: 'foes', list: [['tank', 1]] }]);
  const p = h.get(g.me); assert.deepEqual([p.score, p.hp, p.level, p.clean], [0, 0, 9999, 100]);
});
test('時間切れで、全員に同じ順位が届く', async () => {
  const { h, host, gs } = await party();
  h.setOpts({ min: 3 }); h.start(items, {}); h.go(); gs.forEach(g => g.r.go());
  h.stat({ score: 100, hp: 1, max: 1 }); gs[0].r.stat({ score: 300, hp: 1, max: 1 }); gs[1].r.stat({ score: 200, hp: 1, max: 1 });
  for (let i = 0; i < 182 * 4; i++) { gs.forEach(g => g.r.tick(0.25)); h.tick(0.25); }
  for (const e of [host, ...gs]) assert.deepEqual(has(e.log, 'end')[0][1].map(p => [p.name, p.rank, p.score]), [['のり', 1, 300], ['まき', 2, 200], ['たろう', 3, 100]]);
  h.backToLobby(); assert.equal(gs[0].r.phase, 'lobby');
});
test('降参した人は下位になり、残り1人になったら終わる', async () => {
  const { h, host, gs } = await party();
  h.start(items, {}); h.go();
  gs[0].r.stat({ score: 999, hp: 1, max: 1 }); gs[0].r.tick(0.5); gs[0].r.surrender();
  assert.equal(h.phase, 'play'); assert.ok(gs[1].r.players[1].quit);
  h.surrender(); // 親が降参しても、部屋は続く仕組み。ここでは残り1人なので終わる
  assert.equal(h.phase, 'count'); h.tick(1.1);
  assert.equal(has(host.log, 'end')[0][1][0].name, 'まき');
});
test('切断した人には届かず、親がいなくなったら知らせる', async () => {
  const { net, h, gs } = await party();
  h.start(items, {}); gs[0].r.leave();
  assert.ok(h.players[1].gone); assert.equal(h.phase, 'play');
  h.leave(); assert.equal(has(gs[1].log, 'closed').length, 1); assert.equal(net.guests.size, 1);
});
test('返事のない人は、しばらくすると抜けたことになる', async () => {
  const { h, gs } = await party();
  h.start(items, {}); h.go(); gs.forEach(g => g.r.link.send({ t: 'stat', s: {} }));
  for (let i = 0; i < 40; i++) { h.tick(0.5); gs[1].r.tick(0.5); }
  assert.ok(h.players[1].gone); assert.ok(!h.players[2].gone);
});
test('コンピューターだけが相手でも、最後まで進む', async () => {
  const { h, host } = await party([]);
  h.addCpu(); h.addCpu(); h.setOpts({ min: 3 }); h.itemNames = ['筆圧']; h.start(items, {}); h.go();
  for (let i = 0; i < 200 * 4; i++) h.tick(0.25);
  const end = has(host.log, 'end')[0][1]; assert.equal(end.length, 3); assert.ok(end[0].score > 1000);
  assert.ok(has(host.log, 'event').some(x => x[2].t === 'foes'));
});
// 全員の時計を進める。quiet に入れた人は、固まって何も送らない
const run2 = (sec, h, gs, quiet = []) => { for (let i = 0; i < sec * 4; i++) for (const r of [h, ...gs.map(g => g.r)]) if (!quiet.includes(r)) r.tick(0.25); };
test('降参したあとも部屋に残り、最終結果が届く', async () => {
  const { h, gs } = await party();
  h.setOpts({ min: 3 }); h.start(items, {}); h.go(); gs.forEach(g => g.r.go());
  gs[0].r.surrender(); run2(182, h, gs);
  assert.equal(has(gs[0].log, 'closed').length, 0);
  assert.deepEqual(has(gs[0].log, 'end')[0][1].map(p => [p.name, p.quit]).at(-1), ['のり', true]);
});
test('親が固まったら、ゲストは自分で気づく', async () => {
  const { h, gs } = await party(['のり']);
  h.addCpu(); h.start(items, {}); h.go(); gs.forEach(g => g.r.go());
  run2(8, h, gs, [h]); assert.equal(has(gs[0].log, 'closed').length, 0); // 少しの遅れでは切らない
  run2(5, h, gs, [h]); assert.deepEqual(has(gs[0].log, 'closed'), [['closed', 'play']]);
});
test('待合室と結果の画面では、何もしなくてもつながったまま。固まった人だけ抜ける', async () => {
  const { h, gs } = await party();
  run2(300, h, gs); assert.equal(h.players.length, 3); assert.ok(gs.every(g => !has(g.log, 'closed').length));
  run2(90, h, gs, [gs[0].r]); assert.deepEqual(h.players.map(p => p.name), ['たろう', 'まき']);
  assert.deepEqual(gs[1].r.players.map(p => p.name), ['たろう', 'まき']);
});
