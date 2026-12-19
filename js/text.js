// 渡されたテキストを「打てる形」に変える。
//   文字列 → units（表示する字 + 打つ読み） → phrases（ひと息で打つ文節）
(() => {
  'use strict';
  const Dopa = (globalThis.Dopa ??= {});
  const R = Dopa.Romaji;

  const HAN = /[\p{Script=Han}々〆〇ヵヶ]/u;
  const HAN_RUN = '[\\p{Script=Han}々〆〇ヵヶ]+';
  const KANA = /^[ぁ-ゖァ-ヺー]$/;
  const SMALL = /^[ぁぃぅぇぉゃゅょゎァィゥェォャュョヮ]$/;
  const OPEN = /^[「『（(［\[【〈《〔{｛“‘]$/;
  const CLOSE = /^[」』）)］\]】〉》〕}｝”’、。，．,.!?！？…‥・:;：；ー～〜]$/;
  const SENTENCE_END = /^[。．！？!?]$/;

  const SYMBOL = {
    '、': ',', '，': ',', '。': '.', '．': '.', '・': '/', '「': '[', '」': ']', '『': '[', '』': ']',
    '【': '[', '】': ']', '〈': '<', '〉': '>', '《': '<', '》': '>', '〔': '[', '〕': ']',
    '〜': '~', '～': '~', '—': '-', '–': '-', '―': '-', '−': '-', '‐': '-', '…': '...', '‥': '..',
    '“': '"', '”': '"', '‘': "'", '’': "'", '×': 'x', '￥': '\\', '¥': '\\',
  };

  const toHira = s => s.replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
  const hasKanji = s => HAN.test(s);

  // PDF から写した文章には、見た目が同じ「部首」の文字が混じる（⻑ → 長、⽂ → 文）
  const RADICAL = {};
  '⺟母⺠民⻁虎⻄西⻅見⻆角⻑長⻘青⻝食⻢馬⻣骨⻤鬼⻨麦⻩黄⻫斉⻭歯⻯竜⻲亀'.match(/../g).forEach(([a, b]) => { RADICAL[a] = b; });

  function normalize(text) {
    return String(text)
      .replace(/\r\n?/g, '\n')
      .replace(/[\u200b-\u200f\ufeff\u00ad\ufe00-\ufe0f]/g, '')
      .replace(/[\t\u00a0]/g, ' ')
      .replace(/[\uff61-\uff9f]+/g, s => s.normalize('NFKC'))   // 半角カナ
      .replace(/[\u2e80-\u2fd5]/g, c => RADICAL[c] || c.normalize('NFKC'))
      .replace(/［＃[^］\n]*］/g, '')                            // 青空文庫の注記
      .normalize('NFC');
  }

  // 1 文字を打鍵用の文字列にする。打てない字は ''
  function keysFor(ch, punct) {
    if (KANA.test(ch)) return toHira(ch);
    let s = SYMBOL[ch];
    if (s === undefined) {
      s = ch.normalize('NFKC');
      if (s.length > 1 || s > '~') s = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFKC');
    }
    if (![...s].every(R.isTypeable)) return '';
    if (!punct && !/[A-Za-z0-9ぁ-ゖー ]/.test(s)) return '';
    return s;
  }

  // ---- 読み辞書（kuromoji）。漢字があるときだけ読み込む ----
  let readerPromise = null, onLoad = () => {};
  // progress(読み終えた数, 全部の数)。ネット越しだと辞書（約17MB）の受信に時間がかかるため
  function loadReader(progress = () => {}) {
    onLoad = progress;
    return (readerPromise ??= (async () => {
      const src = {};
      globalThis.KuromojiDictAdd = (name, b64) => { src[name] = b64; };
      const files = ['base', 'cc', 'check', 'tid', 'tid_map', 'tid_pos', 'unk', 'unk_char', 'unk_compat', 'unk_invoke', 'unk_map', 'unk_pos'];
      const all = ['lib/kuromoji.js', ...files.map(f => `lib/dict/${f}.js`)];
      let n = 0;
      await Promise.all(all.map(f => (Dopa.loadScript || injectScript)(f).then(() => onLoad(++n, all.length))));
      globalThis.KuromojiDict = {};
      for (const name in src) {
        KuromojiDict[name] = async () => {
          const bytes = fromBase64(src[name]);
          src[name] = null;
          return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
        };
      }
      return new Promise((res, rej) => kuromoji.builder({ dicPath: 'dict/' }).build((e, t) => (e ? rej(e) : res(t))));
    })().catch(e => { readerPromise = null; throw e; }));
  }
  function injectScript(path) {
    return new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = path; s.onload = res; s.onerror = () => rej(new Error(path + ' を読み込めませんでした'));
      document.head.appendChild(s);
    });
  }
  function fromBase64(b64) {
    if (Uint8Array.fromBase64) return Uint8Array.fromBase64(b64);
    const bin = atob(b64), out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  // 「食べる / たべる」→ 食(た) べ る のように、読みを漢字の部分だけに割り当てる
  function alignReading(surface, reading) {
    const parts = surface.match(new RegExp(`${HAN_RUN}|[^\\p{Script=Han}々〆〇ヵヶ]+`, 'gu'));
    const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = toHira(reading).match(new RegExp('^' + parts.map(p => (hasKanji(p) ? '(.+?)' : `(${esc(toHira(p))})`)).join('') + '$'));
    return m ? parts.map((s, i) => ({ s, r: m[i + 1], kanji: hasKanji(s) })) : [{ s: surface, r: toHira(reading), kanji: true }];
  }

  const CONTENT = new Set(['名詞', '動詞', '形容詞', '副詞', '連体詞', '接続詞', '感動詞', '接頭詞', 'フィラー']);

  // 文字列を語に区切る。[{s, r|null, head: 文節の頭になれるか}]
  function words(line, reader) {
    if (reader && hasKanji(line)) {
      let prev = null;
      return reader.tokenize(line).map(t => {
        const independent = CONTENT.has(t.pos) && !/^(非自立|接尾)$/.test(t.pos_detail_1);
        const glued = prev && (prev.pos === '接頭詞' || (prev.pos === '名詞' && t.pos === '名詞') ||
          (prev.pos === '名詞' && t.basic_form === 'する'));
        prev = t;
        return { s: t.surface_form, r: t.reading && t.reading !== '*' ? t.reading : null, head: independent && !glued };
      });
    }
    const seg = globalThis.Intl?.Segmenter
      ? [...new Intl.Segmenter('ja', { granularity: 'word' }).segment(line)].map(x => x.segment) : [...line];
    const out = [];
    let last = '';
    for (const s of seg) {
      const c = s[0];
      const head = (/[ぁ-ゖ]/.test(last) && !/[ぁ-ゖ]/.test(c) && !/[おご]/.test(last)) || last === ' ';
      out.push({ s, r: null, head });
      last = s[s.length - 1];
    }
    return out;
  }

  // 辞書が苦手な「数＋助数詞」の読み
  const COUNTERS = {};
  ('二日:ふつか 三日:みっか 四日:よっか 五日:いつか 六日:むいか 七日:なのか 八日:ようか 九日:ここのか 十日:とおか 二十日:はつか ' +
   '四人:よにん 一歩:いっぽ 三歩:さんぽ 十歩:じゅっぽ 一本:いっぽん 三本:さんぼん 六本:ろっぽん 八本:はっぽん 十本:じゅっぽん ' +
   '一匹:いっぴき 三匹:さんびき 六匹:ろっぴき 八匹:はっぴき 十匹:じゅっぴき 一杯:いっぱい 三杯:さんばい 一回:いっかい 六回:ろっかい 八回:はっかい 十回:じゅっかい ' +
   '一分:いっぷん 三分:さんぷん 四分:よんぷん 六分:ろっぷん 八分:はっぷん 一冊:いっさつ 八冊:はっさつ 十冊:じゅっさつ 一個:いっこ 六個:ろっこ 八個:はっこ 十個:じゅっこ ' +
   '四時:よじ 七時:しちじ 九時:くじ 一階:いっかい 三階:さんがい 一点:いってん 一切れ:ひときれ')
    .split(' ').forEach(x => { const [k, v] = x.split(':'); COUNTERS[k] = v; });
  const COUNTER_RE = new RegExp(`(?<![一二三四五六七八九十百千万]|《)(${Object.keys(COUNTERS).sort((a, b) => b.length - a.length).join('|')})`, 'g');

  const RUBY = new RegExp(`[｜|]([^《》｜|\\n]+)《([ぁ-ゖァ-ヺー]+)》|(${HAN_RUN})《([ぁ-ゖァ-ヺー]+)》`, 'gu');

  function toUnits(text, { punct = true, reader = null, fixes = {} } = {}) {
    const units = [];
    let tk = 0; // 語の通し番号。同じ語から出た unit は同じ番号になる
    text.split('\n').forEach(line => {
      let hard = true; // 行頭は必ず新しい文節
      const push = u => {
        if (!units.length) hard = true;
        units.push({ s: u.s, r: u.r, head: !!u.head, word: !!u.word, kanji: !!u.kanji, unknown: !!u.unknown, key: u.key, tk, hard });
        hard = false;
      };
      const pushKanji = (s, r, key, head, word) => push({ s, r, key, head, word, kanji: true, unknown: !r });

      const plain = (str, afterRuby) => {
        words(str, reader).forEach((w, wi) => {
          const head = w.head && !(wi === 0 && afterRuby);
          const word = wi > 0 || !afterRuby;
          tk++;
          if (hasKanji(w.s)) {
            const reading = fixes[w.s] || w.r;
            if (reading) alignReading(w.s, reading).forEach((p, i) => {
              if (p.kanji) pushKanji(p.s, p.r, w.s, i === 0 && head, i === 0 && word); else chars(p.s, i === 0 && head, i === 0 && word);
            });
            else for (const run of w.s.match(new RegExp(`${HAN_RUN}|[^\\p{Script=Han}々〆〇ヵヶ]+`, 'gu'))) {
              tk++;
              if (hasKanji(run)) pushKanji(run, fixes[run] || '', run, head, word); else chars(run, false, false);
            }
          } else chars(w.s, head, word);
        });
      };
      const chars = (str, head, word) => {
        const arr = [...str];
        arr.forEach((ch, i) => {
          if (SMALL.test(ch) && units.length && i > 0 && KANA.test(arr[i - 1]) && !SMALL.test(arr[i - 1])) {
            const u = units[units.length - 1];
            u.s += ch; u.r += toHira(ch);
            return;
          }
          const symbol = /[^A-Za-z0-9]/.test(ch) && ch < '\u0080';
          push({ s: ch, r: keysFor(ch, punct), head: head && i === 0, word: (word && i === 0) || symbol || (i > 0 && /[^A-Za-z0-9]/.test(arr[i - 1]) && ch < '\u0080') });
        });
      };

      const counted = (str, afterRuby) => {
        if (!reader) return plain(str, afterRuby);
        let from = 0;
        for (const m of str.matchAll(COUNTER_RE)) {
          if (m.index > from) plain(str.slice(from, m.index), afterRuby || from > 0);
          tk++;
          alignReading(m[0], fixes[m[0]] || COUNTERS[m[0]]).forEach((p, i) => (p.kanji ? pushKanji(p.s, p.r, m[0], i === 0, i === 0) : chars(p.s, false, false)));
          from = m.index + m[0].length;
        }
        if (from < str.length) plain(str.slice(from), afterRuby || from > 0);
      };

      let at = 0;
      for (const m of line.matchAll(RUBY)) {
        if (m.index > at) counted(line.slice(at, m.index), at > 0);
        const s = m[1] || m[3], prev = line[m.index - 1];
        tk++;
        pushKanji(s, toHira(m[2] || m[4]), null, !prev || !/[おごぉ]/.test(prev), true);
        at = m.index + m[0].length;
      }
      if (at < line.length) counted(line.slice(at), at > 0);
    });

    // 空白は英単語の間にあるものだけ打つ
    const ascii = u => u && u.s < '\u0250' && u.s !== ' ';
    units.forEach((u, i) => {
      if (u.s !== ' ') return;
      let j = i + 1;
      while (units[j]?.s === ' ') j++;
      u.r = !u.hard && ascii(units[i - 1]) && ascii(units[j]) && !units[j].hard ? ' ' : '';
    });
    return units;
  }

  const MIN_KEYS = 6, MAX_KEYS = 16, LIMIT_KEYS = 22;

  function toPhrases(units) {
    const phrases = [];
    let cur = null;
    const close = () => { if (cur) phrases.push(cur); cur = null; };
    units.forEach((u, i) => {
      const prev = units[i - 1];
      const keys = R.guideFrom(u.r, 0, ['k']).length;
      const tail = CLOSE.test(u.s) || (u.s === ' ' && !u.hard) || (cur?.keys < 24 && (/^[っんばーぁ-ぉゃゅょッンー]/.test(u.s) || /[っッ]$/.test(prev.s)) && !u.head);
      if (cur) {
        const afterSentence = prev && (SENTENCE_END.test(prev.s) && !/[!-~]/.test(prev.s) || (prev.s === ' ' && units[i - 2] && SENTENCE_END.test(units[i - 2].s)));
        const opens = OPEN.test(u.s) && cur.keys >= 3;
        const head = u.head && !(prev && OPEN.test(prev.s));
        if (u.hard || (!tail && (afterSentence || opens || (head && cur.keys >= MIN_KEYS) ||
          (u.word && cur.keys >= MAX_KEYS) || cur.keys + keys > LIMIT_KEYS && cur.keys >= MIN_KEYS))) close();
      }
      cur ??= { units: [], r: '', keys: 0, hard: u.hard };
      u.from = cur.r.length;
      cur.r += u.r;
      u.to = cur.r.length;
      cur.units.push(u);
      cur.keys += keys;
    });
    close();

    // 打つ字がない文節は前後にくっつけ、短すぎる切れ端は同じ行の前の文節へ寄せる
    const out = [];
    let pending = null;
    const join = (a, b) => {
      for (const u of b.units) { u.from += a.r.length; u.to += a.r.length; }
      return { units: [...a.units, ...b.units], r: a.r + b.r, keys: a.keys + b.keys, hard: a.hard };
    };
    for (let p of phrases) {
      if (pending) { p = join(pending, p); pending = null; }
      const last = out[out.length - 1];
      if (!p.r) { if (last) out[out.length - 1] = join(last, p); else pending = p; continue; }
      if (last && !p.hard && p.keys < 4 && last.keys + p.keys <= LIMIT_KEYS) out[out.length - 1] = join(last, p);
      else out.push(p);
    }
    return out;
  }

  // text → {phrases, keys, chars, unknown, ascii}
  function build(text, opts = {}) {
    const units = toUnits(normalize(text), opts);
    const phrases = toPhrases(units);
    return {
      phrases, units,
      keys: phrases.reduce((a, p) => a + p.keys, 0),
      chars: units.filter(u => u.r).length,
      unknown: units.filter(u => u.unknown).length,
      ascii: phrases.every(p => /^[\x20-\x7e]*$/.test(p.r) && p.units.every(u => u.s < '\u0250')),
    };
  }

  // 空白・改行・ルビを除いた文字だけの並び。打ち方の設定が変わっても、文章の同じ場所は同じ字数目になる
  const bare = text => normalize(text).replace(RUBY, (_, a, b, c) => a || c).replace(/\s/g, '');

  // ルビ付きの部分を除いて、まだ読みの分からない漢字があるか
  const needsReader = text => hasKanji(normalize(text).replace(RUBY, ''));

  Dopa.Text = { build, normalize, bare, needsReader, loadReader, alignReading, toHira, hasKanji, injectScript, fromBase64 };
})();
