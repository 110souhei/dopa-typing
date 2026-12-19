// 打つ文章の流れ（Stream）と、しおり（どこまで打ったか）。画面には触らない。
(() => {
  'use strict';
  const Dopa = (globalThis.Dopa ??= {});
  const { Text, PASSAGES } = Dopa;

  const CHUNK = 3000;          // この字数ずつ読みを調べる（長い文章でも止まらないように）
  const BEFORE = 10, AFTER = 20; // しおりに写しておく、前後の字数

  function split(text) {
    const out = [];
    let buf = '';
    for (let line of text.replace(/\r\n?/g, '\n').split('\n')) {
      while (line.length > CHUNK) {
        const k = line.lastIndexOf('。', CHUNK) + 1 || line.lastIndexOf(' ', CHUNK) + 1 || CHUNK;
        if (buf) { out.push(buf); buf = ''; }
        out.push(line.slice(0, k)); line = line.slice(k);
      }
      if (buf && buf.length + line.length > CHUNK) { out.push(buf); buf = ''; }
      buf += line + '\n';
    }
    if (buf.trim()) out.push(buf);
    return out;
  }

  const tight = s => s.replace(/\s/g, '');
  const faceOf = phrase => tight(phrase.units.map(u => u.s).join(''));

  // 何番目の文節でも at(i) で取り出せる。渡された文章は最後まで行くと先頭へ戻り、
  // src が null のときは用意した文章がランダムに続く。
  // src は [{ id, name, text }]。from = { file, n } を渡すと、file 番目の n 字目を含む文節（start）から始められる。
  // 長い文章の後ろのほうからでも待たせないように、その場所のあるかたまりから先に読む
  class Stream {
    constructor(src, opts, from = null) {
      Object.assign(this, { src, opts, items: [], bag: [], looping: !!src, files: src?.length || 0, len: 0, next: 0, base: 0, start: 0 });
      let total = 0;
      this.chunks = src && src.flatMap((s, file) => {
        let raw = 0;
        return split(s.text).map((text, k) => { const c = { id: s.id, name: s.name, text, file, head: k === 0, raw, whole: s.text.length || 1, from: total, pos: k ? -1 : 0 }; raw += text.length; total += text.length; return c; });
      });
      this.total = total;
      if (!src || !from) return;
      const k = this.chunks.findIndex((c, i) => c.file === from.file && (this.chunks[i + 1]?.file !== c.file || this.pos(i + 1) > from.n));
      if (k < 0) return;
      this.base = k; this.grow();
      this.start = Math.max(0, this.items.findLastIndex(x => x.pos <= from.n));
    }
    // かたまりの先頭が、そのファイルの何字目か
    pos(k) {
      let j = k;
      while (this.chunks[j].pos < 0) j--;
      for (; j < k; j++) this.chunks[j + 1].pos = this.chunks[j].pos + Text.bare(this.chunks[j].text).length;
      return this.chunks[k].pos;
    }
    add(text, info, at) {
      const d = Text.build(text, this.opts), n = d.phrases.length;
      let pos = info.pos;
      d.phrases.forEach((phrase, i) => { this.items.push({ ...info, phrase, pos, ascii: d.ascii, first: i === 0 && info.first, at: at(i / n), end: false }); pos += faceOf(phrase).length; });
    }
    grow() {
      if (!this.chunks) {
        if (!this.bag.length) this.bag = PASSAGES.map((_, k) => k).sort(() => Math.random() - 0.5);
        this.add(PASSAGES[this.bag.pop()].text, { first: true }, u => u);
        this.items.at(-1).end = true;
        return;
      }
      const N = this.chunks.length, k = (this.base + this.next++) % N, c = this.chunks[k];
      this.add(c.text, { id: c.id, name: c.name, file: c.file, first: c.head, pos: this.pos(k), raw: c.raw / c.whole, from: c.from }, u => (c.from + u * c.text.length) / this.total);
      if (k === N - 1 && this.items.length) this.items.at(-1).end = true; // 文章の終わり
      if (this.next === N) { this.len = this.items.length; if (this.len && !this.items.some(x => x.end)) this.items.at(-1).end = true; }
    }
    at(i) {
      while (!this.len && this.items.length <= i + 1 && (!this.chunks || this.next < this.chunks.length)) this.grow();
      return this.items[this.len ? i % this.len : i];
    }
    // i 番目の文節にはさむしおり { id, n: 何字目か, s: 前後の文字, k: s のうち前の字数, r: ファイルの中の進み（0〜1） }
    mark(i) {
      const it = this.looping && this.at(i);
      if (!it) return null;
      let after = '', before = '';
      for (let j = i; after.length < AFTER && (j === i || (this.at(j).file === it.file && this.at(j).pos > it.pos)); j++) after += faceOf(this.at(j).phrase);
      for (let j = i - 1; before.length < BEFORE && j >= 0 && this.at(j).file === it.file && this.at(j).pos < it.pos; j--) before = faceOf(this.at(j).phrase) + before;
      before = before.slice(-BEFORE);
      return { id: it.id, n: it.pos, s: before + after.slice(0, AFTER), k: before.length, r: Math.min(1, this.ratio(it)) };
    }
    ratio(it) { return (it.at * this.total - it.from) / this.src[it.file].text.length + it.raw; }
  }

  let seen = { text: null, b: '' }; // 同じ文章を続けて調べることが多いので、直前のぶんを取っておく
  // しおりの場所が、いまの text の何字目か。文章が書き直されていたら、いちばん近い同じ言葉を探す。なければ -1
  function find(text, m) {
    const s = m.s || '', at = m.n - m.k;
    if (!s) return m.n ? -1 : 0;
    if (seen.text !== text) seen = { text, b: Text.bare(text) };
    const { b } = seen;
    if (b.startsWith(s, at)) return m.n;
    const near = (word, shift) => {
      let best = -1;
      for (let i = b.indexOf(word); i >= 0; i = b.indexOf(word, i + 1)) if (best < 0 || Math.abs(i - at) < Math.abs(best - at)) best = i;
      return best < 0 ? -1 : best + shift;
    };
    if (s.length < BEFORE) return -1; // 短すぎる言葉は、ほかの文章でもたまたま見つかってしまう
    const whole = near(s, m.k);
    return whole >= 0 || s.length - m.k < BEFORE ? whole : near(s.slice(m.k, m.k + BEFORE), 0);
  }

  Dopa.Stream = Object.assign(Stream, { split, find });
})();
