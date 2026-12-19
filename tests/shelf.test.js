// 開いたファイルの一覧
const test = require('node:test'), assert = require('node:assert/strict');
const { run } = require('./load.js');
run('js/shelf.js');
const { add, upgrade, root, label, title, move, remove, index, PASTED } = Dopa.Shelf;
const f = (path, text = path) => ({ path, text });
const paths = lib => lib.files.map(x => x.path);

test('開くたびに後ろへ足され、最初に足したファイルが選ばれる', () => {
  const one = add(null, [f('a.txt')]), copy = structuredClone(one);
  const two = add(one, [f('c.txt'), f('b.txt')]);
  assert.deepEqual(paths(two), ['a.txt', 'c.txt', 'b.txt']);
  assert.equal(two.sel, 1);
  assert.deepEqual(one, copy, '渡した一覧は変わらない');
  assert.equal(add(null, []), null);
  assert.equal(add(two, []).sel, 1);
});

test('同じファイルをもう一度開くと、場所はそのままで中身が新しくなる', () => {
  const lib = add(null, [f('a.txt', '古い'), f('b.txt')]);
  lib.files[0].on = false;
  const again = add(lib, [f('a.txt', '新しい')]);
  assert.deepEqual(again.files[0], { path: 'a.txt', text: '新しい', on: true });
  assert.equal(again.files.length, 2);
  assert.equal(add(null, [f('a.txt', '1'), f('a.txt', '2')]).files.length, 1);
});

test('量が多すぎるぶんは入れず、読めなかったファイルに残す。入れ替えは、古いぶんを引いて数える', () => {
  const lib = add(null, [f('a.txt', 'a'.repeat(2e6)), f('b.txt', 'b'.repeat(2e6)), f('c.txt', 'c')]);
  assert.deepEqual(paths(lib), ['a.txt', 'c.txt']);
  assert.deepEqual(lib.skipped, [{ path: 'b.txt', why: '読み込める量を超えました' }]);
  assert.equal(add(lib, [f('a.txt', 'x'.repeat(2.5e6))]).files[0].text.length, 2.5e6);
  const many = add(null, Array.from({ length: 1002 }, (_, i) => f(`${i}.txt`, 'x')));
  assert.equal(many.files.length, 1000);
  assert.equal(many.skipped.length, 2);
});

test('読めなかったファイルが読めたら、読めなかった一覧から消える', () => {
  const lib = add(null, [f('a.txt')], [{ path: 'b.pdf', why: 'x' }, { path: 'c.pdf', why: 'x' }]);
  assert.deepEqual(add(lib, [f('b.pdf')]).skipped.map(x => x.path), ['c.pdf']);
  assert.equal(add(lib, [], [{ path: 'b.pdf', why: 'y' }]).skipped.length, 2);
});

test('並べ替えても消しても、選んでいるファイルは同じまま', () => {
  const lib = { ...add(null, ['a', 'b', 'c', 'd'].map(x => f(x))), sel: 1 }, now = l => l.files[l.sel].path;
  for (const [i, d, want] of [[1, -1, 'bacd'], [1, 1, 'acbd'], [0, 1, 'bacd'], [3, -1, 'abdc']]) {
    const m = move(lib, i, d);
    assert.equal(paths(m).join(''), want); assert.equal(now(m), 'b');
  }
  assert.equal(move(lib, 0, -1), lib);
  assert.equal(move(lib, 3, 1), lib);
  assert.equal(now(remove(lib, 0)), 'b');
  assert.equal(now(remove(lib, 3)), 'b');
  assert.equal(now(remove(lib, 1)), 'c', '選んでいたものを消したら、次のファイル');
  assert.equal(now(remove({ ...lib, sel: 3 }, 3)), 'c');
  assert.equal(remove(add(null, [f('a')]), 0), null);
});

test('同じフォルダのファイルだけなら、フォルダの名前を見出しにする', () => {
  const one = add(null, [f('本棚/a.txt'), f('本棚/詩/b.txt')]);
  assert.deepEqual([root(one), title(one), label(one, '本棚/詩/b.txt')], ['本棚/', '本棚', '詩/b.txt']);
  const loose = add(add(null, [f(PASTED)]), one.files);
  assert.deepEqual([title(loose), label(loose, '本棚/a.txt'), label(loose, PASTED)], ['本棚', 'a.txt', PASTED]);
  const two = add(one, [f('本棚2/c.txt')]);
  assert.deepEqual([root(two), title(two), label(two, '本棚/a.txt')], ['', '打つファイル', '本棚/a.txt']);
  assert.equal(title(add(null, [f('a.txt')])), '打つファイル');
  assert.equal(index(two, '本棚2/c.txt'), 2);
  assert.equal(index(null, 'a'), -1);
});

test('前の版で保存した一覧を引き継ぐ', () => {
  const old = { name: '本棚', files: [{ path: 'a.txt', text: 'x', on: false }], skipped: [{ path: 'b.pdf', why: 'y' }], sel: 7 };
  const lib = upgrade(old);
  assert.deepEqual(lib, { v: 2, files: [{ path: '本棚/a.txt', text: 'x', on: false }], skipped: [{ path: '本棚/b.pdf', why: 'y' }], sel: 0 });
  assert.equal(upgrade(lib), lib);
  assert.equal(upgrade({ name: '開いたファイル', files: [{ path: 'a.txt', text: 'x', on: true }], sel: 0 }).files[0].path, 'a.txt');
  assert.equal(upgrade(null), null);
});
