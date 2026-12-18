// ローマ字入力エンジン。
// 「し」を si / shi / ci のどれで打っても通るように、
// いま成り立っている打ち方の候補を全部持ちながら 1 打ずつ絞り込む。
(() => {
  'use strict';
  const Dopa = (globalThis.Dopa ??= {});

  // 先頭が画面に出すお手本。続きは同じ字として受け付ける別つづり。
  const TABLE = {
    あ: 'a', い: 'i yi', う: 'u wu whu', え: 'e', お: 'o',
    か: 'ka ca', き: 'ki', く: 'ku cu qu', け: 'ke', こ: 'ko co',
    さ: 'sa', し: 'si shi ci', す: 'su', せ: 'se ce', そ: 'so',
    た: 'ta', ち: 'ti chi', つ: 'tu tsu', て: 'te', と: 'to',
    な: 'na', に: 'ni', ぬ: 'nu', ね: 'ne', の: 'no',
    は: 'ha', ひ: 'hi', ふ: 'fu hu', へ: 'he', ほ: 'ho',
    ま: 'ma', み: 'mi', む: 'mu', め: 'me', も: 'mo',
    や: 'ya', ゆ: 'yu', よ: 'yo',
    ら: 'ra', り: 'ri', る: 'ru', れ: 're', ろ: 'ro',
    わ: 'wa', を: 'wo', ゐ: 'wyi', ゑ: 'wye',
    が: 'ga', ぎ: 'gi', ぐ: 'gu', げ: 'ge', ご: 'go',
    ざ: 'za', じ: 'ji zi', ず: 'zu', ぜ: 'ze', ぞ: 'zo',
    だ: 'da', ぢ: 'di', づ: 'du', で: 'de', ど: 'do',
    ば: 'ba', び: 'bi', ぶ: 'bu', べ: 'be', ぼ: 'bo',
    ぱ: 'pa', ぴ: 'pi', ぷ: 'pu', ぺ: 'pe', ぽ: 'po',
    ぁ: 'la xa', ぃ: 'li xi lyi xyi', ぅ: 'lu xu', ぇ: 'le xe lye xye', ぉ: 'lo xo',
    ゃ: 'lya xya', ゅ: 'lyu xyu', ょ: 'lyo xyo', ゎ: 'lwa xwa', ゕ: 'lka xka', ゖ: 'lke xke',
    ゔ: 'vu', ー: '-',

    きゃ: 'kya', きぃ: 'kyi', きゅ: 'kyu', きぇ: 'kye', きょ: 'kyo',
    ぎゃ: 'gya', ぎぃ: 'gyi', ぎゅ: 'gyu', ぎぇ: 'gye', ぎょ: 'gyo',
    しゃ: 'sya sha', しぃ: 'syi', しゅ: 'syu shu', しぇ: 'sye she', しょ: 'syo sho',
    じゃ: 'ja jya zya', じぃ: 'jyi zyi', じゅ: 'ju jyu zyu', じぇ: 'je jye zye', じょ: 'jo jyo zyo',
    ちゃ: 'tya cha cya', ちぃ: 'tyi cyi', ちゅ: 'tyu chu cyu', ちぇ: 'tye che cye', ちょ: 'tyo cho cyo',
    ぢゃ: 'dya', ぢぃ: 'dyi', ぢゅ: 'dyu', ぢぇ: 'dye', ぢょ: 'dyo',
    てゃ: 'tha', てぃ: 'thi', てゅ: 'thu', てぇ: 'the', てょ: 'tho',
    でゃ: 'dha', でぃ: 'dhi', でゅ: 'dhu', でぇ: 'dhe', でょ: 'dho',
    とぅ: 'twu', どぅ: 'dwu',
    にゃ: 'nya', にぃ: 'nyi', にゅ: 'nyu', にぇ: 'nye', にょ: 'nyo',
    ひゃ: 'hya', ひぃ: 'hyi', ひゅ: 'hyu', ひぇ: 'hye', ひょ: 'hyo',
    びゃ: 'bya', びぃ: 'byi', びゅ: 'byu', びぇ: 'bye', びょ: 'byo',
    ぴゃ: 'pya', ぴぃ: 'pyi', ぴゅ: 'pyu', ぴぇ: 'pye', ぴょ: 'pyo',
    みゃ: 'mya', みぃ: 'myi', みゅ: 'myu', みぇ: 'mye', みょ: 'myo',
    りゃ: 'rya', りぃ: 'ryi', りゅ: 'ryu', りぇ: 'rye', りょ: 'ryo',
    ふぁ: 'fa', ふぃ: 'fi fyi', ふぇ: 'fe fye', ふぉ: 'fo', ふゃ: 'fya', ふゅ: 'fyu', ふょ: 'fyo',
    ゔぁ: 'va', ゔぃ: 'vi vyi', ゔぇ: 've vye', ゔぉ: 'vo', ゔゅ: 'vyu',
    うぁ: 'wha', うぃ: 'wi whi', うぇ: 'we whe', うぉ: 'who', いぇ: 'ye',
    くぁ: 'qa kwa', くぃ: 'qi qyi', くぇ: 'qe qye', くぉ: 'qo', ぐぁ: 'gwa', ぐぃ: 'gwi', ぐぇ: 'gwe', ぐぉ: 'gwo',
    つぁ: 'tsa', つぃ: 'tsi', つぇ: 'tse', つぉ: 'tso', すぁ: 'swa', すぃ: 'swi',
  };
  for (const k in TABLE) TABLE[k] = TABLE[k].split(' ');

  const VOWELISH = /^[aiueoyn]/;

  // i 文字目から始められる打ち方を [{r: つづり, n: 消費する文字数}] で返す
  function optionsAt(str, i, nextFirst) {
    const c = str[i];
    if (c === undefined) return [];
    if (c < '\u0080') return [{ r: c, n: 1 }];
    const out = [];
    const two = str.substr(i, 2);
    if (two.length === 2 && TABLE[two]) for (const r of TABLE[two]) out.push({ r, n: 2 });

    if (c === 'ん') {
      // 次が母音・や行・な行なら n 1 つでは区別できないので nn が必要
      const next = i + 1 < str.length ? optionsAt(str, i + 1, nextFirst).map(o => o.r[0]) : (nextFirst || ['n']);
      if (!next.some(ch => VOWELISH.test(ch))) out.push({ r: 'n', n: 1 });
      out.push({ r: 'nn', n: 1 }, { r: 'xn', n: 1 });
      return out;
    }
    if (c === 'っ') {
      for (const o of optionsAt(str, i + 1, nextFirst)) {
        if (str[i + 1] >= '\u0080' && /^[bcdfghjkmpqrstvwxyzl]/.test(o.r)) {
          out.push({ r: o.r[0] + o.r, n: 1 + o.n });
          if (o.r.startsWith('ch')) out.push({ r: 't' + o.r, n: 1 + o.n });
        }
      }
      for (const r of ['ltu', 'xtu', 'ltsu', 'xtsu']) out.push({ r, n: 1 });
      return out;
    }
    if (TABLE[c]) for (const r of TABLE[c]) out.push({ r, n: 1 });
    return out;
  }

  const isTypeable = ch => (ch >= ' ' && ch <= '~') || ch === 'ん' || ch === 'っ' || !!TABLE[ch];

  // プレイヤーが使ったつづりを覚えて、次からお手本に出す
  const habit = new Map();
  function ordered(str, i, nextFirst) {
    const opts = optionsAt(str, i, nextFirst);
    const h = opts.length && habit.get(str.substr(i, opts[0].n));
    if (!h) return opts;
    const k = opts.findIndex(o => o.r === h);
    return k > 0 ? [opts[k], ...opts.slice(0, k), ...opts.slice(k + 1)] : opts;
  }

  function guideFrom(str, i, nextFirst) {
    let s = '';
    while (i < str.length) {
      const o = ordered(str, i, nextFirst)[0];
      if (!o) { i++; continue; }
      s += o.r; i += o.n;
    }
    return s;
  }

  // 1 文節ぶんの入力状態
  class Matcher {
    constructor(str, { caseSensitive = false, nextFirst = null } = {}) {
      this.str = str;
      this.cs = caseSensitive;
      this.nextFirst = nextFirst;
      this.typed = '';
      this.done = str.length === 0;
      this.trailingN = false; // 「ん」を n 1 つで終えた。癖で打たれる 2 つ目の n は見逃す
      this.cands = this.expand(0);
    }
    expand(i) {
      return ordered(this.str, i, this.nextFirst).map(o => ({ i, r: o.r, n: o.n, p: 0 }));
    }
    norm(ch) { return this.cs ? ch : ch.toLowerCase(); }
    // 合っていれば true。違っていれば状態を変えずに false
    input(key) {
      if (this.done) return false;
      const k = this.norm(key);
      const next = [];
      let finished = null;
      for (const c of this.cands) {
        const want = this.str.charCodeAt(c.i) < 128 ? this.norm(c.r[c.p]) : c.r[c.p];
        const got = this.str.charCodeAt(c.i) < 128 ? k : key.toLowerCase();
        if (want !== got) continue;
        if (c.p + 1 < c.r.length) { next.push({ ...c, p: c.p + 1 }); continue; }
        const end = c.i + c.n;
        if (c.r.length > 1 && this.str.charCodeAt(c.i) >= 128 && this.str[c.i] !== 'っ' && this.str[c.i] !== 'ん') {
          habit.set(this.str.substr(c.i, c.n), c.r);
        }
        if (end >= this.str.length) finished = c; else next.push(...this.expand(end));
      }
      if (finished) {
        this.done = true;
        this.trailingN = finished.r === 'n' && this.str[finished.i] === 'ん';
        this.typed += key;
        this.cands = [];
        return true;
      }
      if (!next.length) return false;
      this.cands = next;
      this.typed += key;
      return true;
    }
    // 候補は優先順に並んでいるので、先頭がそのままお手本になる
    get best() { return this.cands[0]; }
    // これから打つ文字列（お手本）
    get rest() {
      if (this.done) return '';
      const c = this.best;
      return c.r.slice(c.p) + guideFrom(this.str, c.i + c.n, this.nextFirst);
    }
    get nextKey() { return this.rest[0] || ''; }
    // 打ちかけの字も含めた進み具合（表示用）
    get progress() {
      if (this.done) return this.str.length;
      const c = this.best;
      return c.i + c.n * (c.p / c.r.length);
    }
  }

  const firstKeys = str => [...new Set(optionsAt(str, 0, null).map(o => o.r[0].toLowerCase()))];

  Dopa.Romaji = { Matcher, optionsAt, guideFrom, isTypeable, firstKeys, habit, TABLE };
})();
