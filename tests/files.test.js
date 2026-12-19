// 文字コードの判定など、ファイル読み取りのうちブラウザなしで試せる部分。実行: node --test "tests/*.test.js"
const test = require('node:test'), assert = require('node:assert/strict');
const { run } = require('./load.js');
['js/romaji.js', 'js/text.js', 'js/files.js'].forEach(run);
const { Files, Text } = Dopa;

test('文字コードを見分ける', () => {
  assert.equal(Files.decode(new TextEncoder().encode('日本語')), '日本語');
  assert.equal(Files.decode(Uint8Array.from([0x93, 0xfa, 0x96, 0x7b, 0x8c, 0xea, 0x82, 0xc5, 0x82, 0xb7])), '日本語です');       // Shift_JIS
  assert.equal(Files.decode(Uint8Array.from([0xc6, 0xfc, 0xcb, 0xdc, 0xb8, 0xec, 0xa4, 0xc7, 0xa4, 0xb9])), '日本語です');       // EUC-JP
  assert.equal(Files.decode(Uint8Array.from([0xff, 0xfe, 0xe5, 0x65, 0x2c, 0x67])), '日本');                                     // UTF-16（BOMあり）
  assert.equal(Files.decode(Uint8Array.from([...'hello world'].flatMap(c => [c.charCodeAt(0), 0]))), 'hello world');             // UTF-16（BOMなし）
  assert.throws(() => Files.decode(Uint8Array.from({ length: 300 }, (_, i) => (i * 7) % 256)));
});

test('RTF の日本語を取り出す', () => {
  assert.equal(Files.fromRtf(String.raw`{\rtf1\ansi\ansicpg932{\fonttbl{\f0 MS Gothic;}}{\*\generator x;}\f0 \'83\'8a\'83\'62\'83\'60\par \u25991?\u31456?}`), 'リッチ\n文章');
});

test('PDF の折り返しをつなぎ直し、段落は残す', () => {
  assert.equal(Files.unwrap(['昔々あるところに、とても長い文章を書くのが好', 'きな人がいた。', '次の段落はここから始まる。']), '昔々あるところに、とても長い文章を書くのが好きな人がいた。\n次の段落はここから始まる。');
  assert.equal(Files.unwrap(['English words wrap across lines', 'as well.', '12']), 'English words wrap across lines as well.');
  assert.equal(Text.normalize('⻑い⽂章'), '長い文章');
});

test('隠しファイルは無視し、空のファイルは理由つきで飛ばす', async () => {
  const f = (path, text) => ({ path, file: new Blob([text]) });
  const r = await Files.read([f('a/第10章.txt', '十'), f('a/第2章.log', '二'), f('a/.git/config', 'x'), f('a/空.txt', ''), f('a/絵.png', 'x')]);
  assert.deepEqual(r.items.map(x => x.path), ['a/第2章.log', 'a/第10章.txt']);
  assert.deepEqual(r.skipped.map(x => x.path).sort(), ['a/空.txt', 'a/絵.png'].sort());
});

test('ファイルは、数字・漢数字・上中下の順に並ぶ', () => {
  const sort = s => s.split(' ').sort(Dopa.Files.natural).join(' ');
  assert.equal(sort('10.txt 2.txt 1.txt'), '1.txt 2.txt 10.txt');
  assert.equal(sort('第三章.txt 第十二章.txt 第二章.txt 第一章.txt 第十章.txt 第二十章.txt'), '第一章.txt 第二章.txt 第三章.txt 第十章.txt 第十二章.txt 第二十章.txt');
  assert.equal(sort('下巻.txt 上巻.txt 中巻.txt'), '上巻.txt 中巻.txt 下巻.txt');
  assert.equal(sort('本(下).txt 本(上).txt'), '本(上).txt 本(下).txt');
});
