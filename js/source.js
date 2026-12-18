// 打つ文章の管理。テキスト欄・読み込んだフォルダ・読みの修正・プレビューと、
// ゲームへ文節を渡す Stream。
(() => {
  'use strict';
  const Dopa = (globalThis.Dopa ??= {});
  const { Text, Files, PASSAGES, UI: { $, el, fmt, store, save, keep, toast } } = Dopa;

  const CHUNK = 3000;      // この字数ずつ読みを調べる（長い文章でも止まらないように）
  const PREVIEW = 20000;   // プレビューで調べる字数の上限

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

  // 何番目の文節でも at(i) で取り出せる。渡された文章は最後まで行くと先頭へ戻り、
  // src が null のときは用意した文章がランダムに続く
  class Stream {
    constructor(src, opts) {
      Object.assign(this, { opts, items: [], bag: [], looping: !!src, files: src?.length || 0, len: 0, next: 0 });
      let from = 0;
      this.chunks = src && src.flatMap((s, file) => split(s.text).map(text => { const c = { text, file, name: s.name, from }; from += text.length; return c; }));
      this.total = from;
    }
    add(text, info, at) {
      const d = Text.build(text, this.opts);
      d.phrases.forEach((phrase, i) => this.items.push({ ...info, phrase, ascii: d.ascii, first: i === 0 && info.first, at: at(i / d.phrases.length), end: false }));
      return d.phrases.length;
    }
    grow() {
      if (!this.chunks) {
        if (!this.bag.length) this.bag = PASSAGES.map((_, k) => k).sort(() => Math.random() - 0.5);
        this.add(PASSAGES[this.bag.pop()].text, { first: true }, u => u);
        this.items.at(-1).end = true;
        return;
      }
      const c = this.chunks[this.next++], prev = this.items.at(-1);
      this.add(c.text, { name: c.name, file: c.file, first: !prev || prev.file !== c.file }, u => (c.from + u * c.text.length) / this.total);
      if (this.next === this.chunks.length && this.items.length) { this.len = this.items.length; this.items.at(-1).end = true; }
    }
    at(i) {
      while (!this.len && this.items.length <= i + 1 && (!this.chunks || this.next < this.chunks.length)) this.grow();
      return this.items[this.len ? i % this.len : i];
    }
  }

  // ---- テキスト欄 ----
  const box = $('#text'), status = $('#status');
  let lib = null;          // {name, files: [{path, text, on}], skipped, sel}
  let job = 0, debounce = 0;
  let ready = null;        // 直近の調べ終わりを待つ約束

  const sources = () => {
    if (lib) return lib.files.filter(f => f.on && f.text.trim()).map(f => ({ name: f.path, text: f.text }));
    return box.value.trim() ? [{ name: '', text: box.value }] : null;
  };
  async function readerFor(texts) {
    if (!texts.some(Text.needsReader)) return { reader: null };
    const web = location.protocol !== 'file:';
    try { return { reader: await Text.loadReader((i, n) => { if (web && i < n) status.textContent = `読みの辞書を受信しています… ${i} / ${n}（初回だけ時間がかかります）`; }) }; } catch (e) { console.error(e); return { reader: null, failed: true }; }
  }

  async function analyze() {
    const me = ++job, text = box.value, notes = [];
    if (lib) { lib.files[lib.sel].text = text; keep.set('library', lib); } else { store.text = text; save(); }
    $('#preview').hidden = true;
    if (!lib && !text.trim()) { status.textContent = `空のままはじめると、用意した${PASSAGES.length}種類の文章からランダムに出ます。`; return; }
    const part = text.slice(0, PREVIEW);
    if (Text.needsReader(part)) { status.textContent = '漢字の読みを調べています…'; await new Promise(r => setTimeout(r, 20)); }
    const { reader, failed } = await readerFor([part]);
    if (me !== job) return;
    const doc = Text.build(part, { punct: store.opts.punct, reader, fixes: store.fixes });
    const keys = doc.keys * (text.length / (part.length || 1));
    if (lib) {
      const on = sources(), chars = on.reduce((a, s) => a + s.text.length, 0);
      notes.push(on.length ? `${lib.files.length}ファイル中${on.length}ファイル・${fmt(chars)}字を順番に打ち、最後まで行くと先頭へ戻ります` : '打つファイルを1つ以上選んでください');
      if (!doc.keys) notes.push('表示中のファイルには打てる文字がありません');
    } else if (!doc.keys) { status.textContent = '打てる文字がありません。ひらがな・漢字・英数字を含む文章を入れてください。'; return; } else notes.push(`${fmt(doc.chars * (text.length / part.length))}字・約${fmt(keys)}打で1周`);
    if (failed) notes.push('読みの辞書を読み込めなかったため、漢字は飛ばします');
    else if (doc.unknown) notes.push(`読めない漢字が${doc.unknown}か所（飛ばします。下をクリックで読みを入れられます）`);
    else if (Text.hasKanji(part)) notes.push('読みが違っていたら、下の漢字をクリックして直せます');
    status.textContent = notes.join(' ／ ');
    renderPreview(doc);
  }
  const changed = () => { clearTimeout(debounce); job++; status.textContent = '…'; debounce = setTimeout(() => { ready = analyze(); }, 450); };

  // はじめる直前に呼ぶ。打てる状態の Stream か、打てないときは null を返す
  async function prepare() {
    clearTimeout(debounce);
    ready = analyze();
    await ready;
    const src = sources();
    if (src && !src.length) { toast('打つファイルを1つ以上選んでください'); return null; }
    const { reader } = src ? await readerFor(src.map(s => s.text)) : { reader: null };
    const st = new Stream(src, { punct: store.opts.punct, reader, fixes: store.fixes });
    if (!st.at(0)) { toast('打てる文字がありません'); return null; }
    return st;
  }

  // ---- 読みのプレビューと修正 ----
  function renderPreview(d) {
    const p = $('#preview');
    p.replaceChildren();
    p.hidden = !d.units.some(u => u.kanji);
    if (p.hidden) return;
    const LIMIT = 1500;
    let i = 0;
    while (i < d.units.length && i < LIMIT) {
      const u = d.units[i];
      if (i && u.hard) p.append(el('br'));
      let j = i;
      while (j < d.units.length && d.units[j].tk === u.tk && (j === i || !d.units[j].hard)) j++;
      const group = d.units.slice(i, j), key = group.find(x => x.kanji)?.key;
      const inner = group.map(x => (x.kanji ? el('ruby', '', x.s, el('rt', '', x.r || '？')) : document.createTextNode(x.s)));
      if (key) {
        const b = el('button', 'word' + (group.some(x => x.unknown) ? ' unknown' : ''), ...inner);
        b.type = 'button'; b.title = '読みを直す';
        const surface = group.map(x => x.s).join('');
        b.onclick = () => editReading(b, surface, group.map(x => x.r).join(''));
        p.append(b);
      } else p.append(...inner);
      i = j;
    }
    if (i < d.units.length) p.append(el('span', 'more', ' …続きはゲーム内で読みます'));
  }
  function editReading(btn, surface, reading) {
    const inp = el('input', 'fix');
    inp.value = reading; inp.size = Math.max(4, reading.length + 2); inp.setAttribute('aria-label', `「${surface}」の読み`);
    btn.replaceWith(inp); inp.focus(); inp.select();
    let finished = false;
    const finish = ok => {
      if (finished) return;
      const v = Text.toHira(inp.value.trim());
      if (ok && v && !/^[ぁ-ゖー]+$/.test(v)) { toast('読みはひらがなで入力してください'); inp.focus(); return; }
      finished = true;
      if (ok && v !== reading) { if (v) store.fixes[surface] = v; else delete store.fixes[surface]; save(); }
      const top = $('#preview').scrollTop;
      analyze().then(() => { $('#preview').scrollTop = top; });
    };
    inp.onkeydown = e => { if (e.isComposing) return; if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); finish(true); } if (e.key === 'Escape') { e.stopPropagation(); finish(false); } };
    inp.onblur = () => finish(/^[ぁ-ゖァ-ヺー]*$/.test(inp.value.trim()));
  }

  // ---- 読み込んだファイルの一覧 ----
  function drawLib() {
    $('#files').hidden = !lib;
    $('#sheet').classList.toggle('lib', !!lib);
    if (!lib) return;
    $('#files-name').textContent = lib.name;
    $('#files ul').replaceChildren(...lib.files.map((f, i) => {
      const c = el('input'), b = el('button', i === lib.sel ? 'on' : '', el('span', '', f.path), el('small', '', `${fmt(f.text.length)}字`));
      c.type = 'checkbox'; c.checked = f.on; c.setAttribute('aria-label', `${f.path} を打つ`);
      c.onchange = () => { f.on = c.checked; changed(); };
      b.type = 'button'; b.title = f.path;
      b.onclick = () => { lib.files[lib.sel].text = box.value; lib.sel = i; box.value = f.text; box.scrollTop = 0; drawLib(); changed(); };
      return el('li', '', c, b);
    }));
    const bad = $('#files-bad'), n = lib.skipped.length;
    bad.hidden = !n;
    bad.querySelector('summary').textContent = `読めなかったファイル ${n}`;
    bad.querySelector('div').replaceChildren(...lib.skipped.slice(0, 200).map(s => el('p', '', el('b', '', s.path), ` ${s.why}`)));
  }
  const setAll = on => { lib.files.forEach(f => { f.on = on; }); drawLib(); changed(); };
  $('#files-all').onclick = () => setAll(true);
  $('#files-none').onclick = () => setAll(false);

  let loading = 0;
  async function load(listP, folder) {
    const me = ++loading;
    clearTimeout(debounce); job++;
    status.textContent = '読み込んでいます…';
    document.body.classList.add('loading');
    let list = [], res = { items: [], skipped: [] };
    try {
      list = await listP;
      res = await Files.read(list, (i, n, path) => { if (me === loading) status.textContent = `読み込んでいます… ${i + 1} / ${n}　${path}`; });
    } catch (e) { console.error(e); toast('読み込めませんでした'); }
    if (me !== loading) return;
    document.body.classList.remove('loading');
    const { items, skipped } = res, dir = folder || items.some(x => x.path.includes('/'));
    if (!items.length) {
      toast(skipped.length === 1 ? `${skipped[0].path}：${skipped[0].why}` : list.length ? '文字を読み取れるファイルがありませんでした' : 'ファイルがありませんでした', 6000);
      changed();
      return;
    }
    if (items.length === 1 && !dir) { lib = null; keep.set('library', null); box.value = items[0].text; } else {
      const root = items[0].path.split('/')[0] + '/', one = dir && [...items, ...skipped].every(x => x.path.startsWith(root));
      const cut = x => ({ ...x, path: one ? x.path.slice(root.length) : x.path });
      lib = { name: one ? root.slice(0, -1) : '開いたファイル', files: items.map(x => ({ ...cut(x), on: true })), skipped: skipped.map(cut), sel: 0 };
      box.value = lib.files[0].text;
    }
    toast(`${items.length}ファイルを読み込みました${skipped.length ? `（${skipped.length}ファイルは読めませんでした）` : ''}`);
    drawLib(); changed();
  }

  // ---- つなぎ込み ----
  box.addEventListener('input', changed);
  $('#clear').onclick = () => { lib = null; keep.set('library', null); box.value = ''; drawLib(); changed(); box.focus(); };
  $('#sample').onclick = () => { lib = null; keep.set('library', null); drawLib(); box.value = '今日は朝から雨が降っていたので、部屋で新しいキーボードの箱を開けた。\n打つたびに小気味いい音がして、気がつくと日記を三ページも書いていた。\n内容はほとんど、キーボードの感想だった。'; changed(); };
  for (const [btn, input, folder] of [['#open', '#file', false], ['#open-dir', '#dir', true]]) {
    $(btn).onclick = () => $(input).click();
    $(input).onchange = e => { const list = Files.fromInput(e.target.files); e.target.value = ''; if (list.length) load(list, folder); };
  }
  const onTitle = () => document.body.dataset.screen === 'title';
  const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
  addEventListener('dragover', e => { if (!hasFiles(e)) return; e.preventDefault(); if (onTitle()) document.body.classList.add('drag'); });
  addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('drag'); });
  addEventListener('drop', e => { if (!hasFiles(e)) return; e.preventDefault(); document.body.classList.remove('drag'); if (onTitle()) load(Files.fromDrop(e.dataTransfer), false); });

  async function init() {
    box.value = store.text;
    const old = await keep.get('library');
    if (old?.files?.length) { lib = old; box.value = lib.files[lib.sel].text; }
    drawLib();
    ready = analyze();
  }

  Dopa.Source = { init, prepare, changed, Stream, split };
})();
