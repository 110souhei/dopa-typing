// 実行: node --test "tests/*.test.js"
const test = require('node:test'), assert = require('node:assert/strict');
const { run } = require('./load.js');
['js/romaji.js', 'js/text.js', 'js/passages.js'].forEach(run);
const { Romaji: R, Text: T } = Dopa;

function types(str, keys, opts) {
  const m = new R.Matcher(str, opts);
  for (const k of keys) if (!m.input(k) && !(m.trailingN && k === 'n')) return false;
  return m.done;
}

test('同じかなを複数のつづりで打てる', () => {
  for (const k of ['sinbun', 'shinbun', 'sinnbunn', 'cinnbun']) assert.ok(types('しんぶん', k, { nextFirst: ['k'] }), k);
  for (const k of ['jisyo', 'zisho', 'jisilyo', 'jishixyo']) assert.ok(types('じしょ', k), k);
  for (const k of ['tyotto', 'chotto', 'choltuto', 'tiloxtsuto'.replace('lo', 'lyo')]) assert.ok(types('ちょっと', k), k);
  for (const k of ['macchi', 'matchi', 'matti']) assert.ok(types('まっち', k), k);
  assert.ok(types('ふぁっくす', 'fakkusu'));
  assert.ok(types('こーひー', 'ko-hi-'));
});

test('「ん」の n の数', () => {
  assert.ok(!types('かんい', 'kani'), '母音の前は nn が必要');
  assert.ok(types('かんい', 'kanni'));
  assert.ok(!types('こんにちは', 'konitiha'));
  assert.ok(types('こんにちは', 'konnnitiha'));
  assert.ok(types('こんや', 'konnya'));
  assert.ok(types('ほん', 'hon', { nextFirst: ['w'] }));
  assert.ok(!types('ほん', 'hon', { nextFirst: ['a'] }));
  const m = new R.Matcher('ほん', { nextFirst: ['w'] });
  [...'hon'].forEach(k => m.input(k));
  assert.ok(m.trailingN);
  const g = new R.Matcher('かんじ');
  [...'kan'].forEach(k => g.input(k));
  assert.equal(g.rest.replace('zi', 'ji'), 'ji');
});

test('ミスは状態を変えない・お手本どおりに打てば必ず終わる', () => {
  const m = new R.Matcher('きゃっちゃー');
  assert.ok(!m.input('z'));
  let n = 0;
  while (!m.done && n++ < 50) assert.ok(m.input(m.nextKey));
  assert.ok(m.done);
});

test('大文字小文字', () => {
  assert.ok(types('Hello', 'hello'));
  assert.ok(!types('Hello', 'hello', { caseSensitive: true }));
  assert.ok(types('Hello', 'Hello', { caseSensitive: true }));
});

test('英文・改行・空白・打てない字', () => {
  const d = T.build('Hello,  world.\n  It’s café 🎉 time');
  assert.equal(d.phrases.map(p => p.r).join(''), "Hello, world.It's cafetime");
});

test('青空文庫形式のルビ', () => {
  const d = T.build('吾輩《わがはい》は｜猫《ねこ》である。');
  assert.equal(d.phrases.map(p => p.r).join(''), 'わがはいはねこである.');
  assert.equal(d.unknown, 0);
  assert.ok(!T.needsReader('吾輩《わがはい》は猫《ねこ》である。'));
});

test('句読点を打たない設定', () => {
  assert.equal(T.build('はい、「どうぞ」。', { punct: false }).phrases.map(p => p.r).join(''), 'はいどうぞ');
});

test('読みを漢字だけに割り当てる', () => {
  assert.deepEqual(T.alignReading('取り組み', 'トリクミ').map(p => p.r), ['と', 'り', 'く', 'み']);
  assert.deepEqual(T.alignReading('打合せ', 'ウチアワセ').map(p => p.r), ['うちあわ', 'せ']);
  assert.deepEqual(T.alignReading('食べる', 'タベル').map(p => [p.s, p.r]), [['食', 'た'], ['べる', 'べる']]);
});

test('読みのない漢字は unknown になり、打鍵から外れる', () => {
  const d = T.build('猫です');
  assert.equal(d.unknown, 1);
  assert.equal(d.phrases.map(p => p.r).join(''), 'です');
});

test('漢字交じり文に辞書で読みが付く', async () => {
  const reader = await T.loadReader();
  const d = T.build('今日は天気が良いので、公園を散歩しながら新しいゲームの企画を考えた。', { reader });
  assert.equal(d.unknown, 0);
  const r = d.phrases.map(p => p.r).join('');
  assert.match(r, /^きょうはてんきが/);
  assert.match(r, /こうえんをさんぽしながらあたらしいげーむのきかくをかんがえた\.$/);
  assert.match(T.build('二日目の一歩', { reader }).phrases.map(p => p.r).join(''), /^ふつかめのいっぽ$/);
  const f = T.build('今日は', { reader, fixes: { 今日: 'こんにち' } });
  assert.equal(f.phrases[0].r, 'こんにちは');
});

test('内蔵の文章はすべて最後まで打てて、読みも揃っている', async () => {
  const reader = await T.loadReader();
  const diff = [];
  for (const p of Dopa.PASSAGES) {
    const d = T.build(p.text);
    assert.equal(d.unknown, 0, p.text);
    d.phrases.forEach((ph, i) => {
      const m = new R.Matcher(ph.r, { nextFirst: R.firstKeys(d.phrases[(i + 1) % d.phrases.length].r) });
      let n = 0;
      while (!m.done && n++ < 99) assert.ok(m.input(m.nextKey), ph.r);
      assert.ok(m.done, ph.r);
      assert.ok(ph.keys <= 30, `長すぎる文節: ${ph.r}`);
    });
    const bare = p.text.replace(/《[^》]*》|｜/g, '');
    const auto = T.build(bare, { reader }).phrases.map(x => x.r).join('');
    if (auto !== d.phrases.map(x => x.r).join('')) diff.push([p.text, auto]);
  }
  if (process.env.SHOW_DIFF) diff.forEach(x => console.log(x.join('\n   → ')));
});
