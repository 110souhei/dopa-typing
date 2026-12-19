// 打つ文章の流れと、しおり（続きから始める）
const test = require('node:test'), assert = require('node:assert/strict');
const { run } = require('./load.js');
['js/romaji.js', 'js/text.js', 'js/passages.js', 'js/stream.js'].forEach(run);
const { Text, Stream, PASSAGES } = Dopa;
const face = it => it.phrase.units.map(u => u.s).join('').replace(/\s/g, '');
const src = (...texts) => texts.map((text, i) => ({ id: `${i}.txt`, name: `${i}`, text }));
const novel = n => Array.from({ length: n }, (_, i) => `第${i}章。あさのひかりがまどから${i}かいさしこんだ。\nねこは、${i}ほんめのしっぽをゆらして　わらった。`).join('\n\n');
const all = st => { const out = []; for (let i = 0; !out.at(-1)?.end; i++) out.push(st.at(i)); return out; };
const from = (texts, m, opts = {}) => { const s = src(...texts), file = s.findIndex(x => x.id === m.id); return new Stream(s, opts, { file, n: Stream.find(s[file].text, m) }); };

test('文節の字数目は、空白とルビを除いた文章の位置と一致する', () => {
  const texts = [novel(400), '｜打鍵《だけん》は　吾輩《わがはい》の\n\n\nたのしみ。 Hello,  World! 《注》も。', ...PASSAGES.map(p => p.text)];
  const st = new Stream(src(...texts), {});
  for (const it of all(st)) assert.ok(Text.bare(texts[it.file]).startsWith(face(it), it.pos), `${it.file} ${it.pos} ${face(it)}`);
});

test('読みの辞書を使っても、位置はずれない', async () => {
  const reader = await Text.loadReader(), text = PASSAGES.map(p => p.text).join('\n') + '\n二十日に、三本の鉛筆と一匹の猫。<tag> & 100% の「力」…！？';
  const st = new Stream(src(text), { reader });
  for (const it of all(st)) assert.ok(Text.bare(text).startsWith(face(it), it.pos), `${it.pos} ${face(it)}`);
  const st2 = from([text], st.mark(90), { reader }); assert.equal(st2.at(st2.start).pos, st.at(90).pos);
});

test('どこにはさんでも、同じ文節から始まり、最後まで行くと全部を1周する', () => {
  const texts = [novel(300), 'みじかい。', novel(5)], st = new Stream(src(...texts), {}), list = all(st);
  for (const i of [0, 1, 7, 333, 1200, list.length - 30, list.length - 1]) {
    const m = st.mark(i), st2 = from(texts, m), it = st2.at(st2.start);
    assert.equal(it.pos, list[i].pos, `${i}`); assert.equal(it.file, list[i].file); assert.equal(face(it), face(list[i]));
    let n = 0, end = st2.start; while (!st2.at(end).end) { assert.equal(face(st2.at(end)), face(list[i + n])); end++; n++; }
    assert.equal(i + n, list.length - 1, '文章の終わりまで同じ順番');
    assert.equal(face(st2.at(end + 1)), face(list[0]), '終わったら先頭へ');
    assert.equal(st2.at(end + 1).at, 0);
    for (let k = end; !st2.len; k++) st2.at(k);
    assert.equal(st2.len, list.length); assert.equal(st2.items.filter(x => x.end).length, 1);
  }
});

test('後ろのほうから始めても、その場所のかたまりだけを読む', () => {
  const texts = [novel(3000)], st = new Stream(src(...texts), {}), at = Text.bare(texts[0]).length - 200;
  const far = new Stream(src(...texts), {}, { file: 0, n: at });
  assert.ok(st.chunks.length > 30); assert.equal(far.next, 1);
  const it = far.at(far.start); assert.ok(it.pos <= at && far.at(far.start + 1).pos > at); assert.ok(it.at > 0.99);
});

test('しおりの進みは、ファイルの中の割合', () => {
  const st = new Stream(src(novel(40), novel(40)), {}), list = all(st), k = list.findIndex(x => x.file === 1);
  assert.equal(st.mark(0).r, 0); assert.equal(st.mark(k).r, 0); assert.equal(st.mark(k).n, 0);
  const r = st.mark(k + ((list.length - k) >> 1)).r; assert.ok(r > 0.4 && r < 0.6, String(r));
  assert.equal(new Stream(null, {}).mark(0), null);
});

test('打ち方の設定を変えても、同じ場所から始まる', () => {
  const texts = [novel(50)], st = new Stream(src(...texts), { punct: true }), m = st.mark(120);
  const st2 = from(texts, m, { punct: false }), it = st2.at(st2.start);
  assert.ok(it.pos <= m.n && st2.at(st2.start + 1).pos > m.n);
});

test('文章を直しても、近くの同じ言葉から始まる。別の文章なら見つからない', () => {
  const text = novel(60), st = new Stream(src(text), {}), m = st.mark(200), b = Text.bare(text);
  assert.equal(Stream.find(text, m), m.n);
  const added = 'まえがきを、あとから書き足した。'; assert.equal(Stream.find(added + '\n' + text, m), m.n + added.length);
  const cut = 'あいうえお。' + text.slice(text.indexOf('第10章')), n = Stream.find(cut, m);
  assert.equal(Text.bare(cut).slice(n, n + 15), b.slice(m.n, m.n + 15));
  assert.equal(Stream.find('まったく別の、とても短い文章。', m), -1);
  assert.equal(Stream.find('', m), -1);
});

test('短い文章や、打てる字のない部分があっても止まらない', () => {
  for (const text of ['あ', 'あ。い。', '……\nねこ\n……', '★★★\n\nねこがいる。\n\n★★★']) {
    const st = new Stream(src(text), {});
    for (let i = 0; i < 6; i++) { const m = st.mark(i), n = Stream.find(text, m); assert.equal(n, m.n); const st2 = from([text], m); assert.equal(face(st2.at(st2.start)), face(st.at(i))); }
  }
  assert.equal(new Stream(src('★★★'), {}).at(0), undefined);
});

test('同じ言葉がくり返す文章でも、打っていた場所に戻る', () => {
  const text = 'たまごたまごたまごたまご。\n'.repeat(300), st = new Stream(src(text), {});
  for (const i of [50, 400]) assert.equal(Stream.find(text, st.mark(i)), st.mark(i).n);
});
