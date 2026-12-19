// 打つ文章の管理。テキスト欄・開いたファイルの一覧・しおり・読みの修正・プレビュー。
(() => {
  'use strict';
  const Dopa = (globalThis.Dopa ??= {});
  const { Text, Files, Shelf, Stream, PASSAGES, UI: { $, el, fmt, store, save, marks, saveMarks, keep, toast } } = Dopa;

  const PREVIEW = 20000;   // プレビューで調べる字数の上限
  const SAVE_AFTER = 10;   // 最初から打ち直したとき、この数の文節を打つまでは前のしおりを残す（押し間違えても戻れるように）
  const EXAMPLE = '今日は朝から雨が降っていたので、部屋で新しいキーボードの箱を開けた。\n打つたびに小気味いい音がして、気がつくと日記を三ページも書いていた。\n内容はほとんど、キーボードの感想だった。';

  // ---- テキスト欄 ----
  const box = $('#text'), status = $('#status');
  let lib = null;          // { files: [{ path, text, on }], skipped, sel }（shelf.js）
  let job = 0, debounce = 0;
  let ready = null;        // 直近の調べ終わりを待つ約束

  const sources = () => {
    if (lib) return lib.files.filter(f => f.on && f.text.trim()).map(f => ({ id: f.path, name: Shelf.label(lib, f.path), text: f.text }));
    return box.value.trim() ? [{ id: '', name: '', text: box.value }] : null;
  };
  // テキスト欄に書いたぶんを、一覧にも入れておく
  const sync = () => { if (lib) lib.files[lib.sel].text = box.value; };

  // ---- しおり ----
  // いま打つ文章のうち、いちばん新しいしおりの場所 { file, n, m }。先頭から打つときは null
  function place(src = sources()) {
    let file = -1, m = null;
    src?.forEach((s, i) => { const x = marks[s.id]; if (x && (!m || x.t > m.t)) { file = i; m = x; } });
    if (!m) return null;
    const n = m.done ? 0 : Stream.find(src[file].text, m);
    return n < 0 || (!n && !file) ? null : { file, n, m, name: src[file].name };
  }
  // i 番目の文節の前まで打ったので、そこにはさむ
  function bookmark(st, i) {
    if (!st.looping || !st.src || (st.hold && i - st.start < SAVE_AFTER)) return;
    const was = st.at(i - 1), m = st.mark(i), t = Date.now();
    st.hold = false;
    if (was.end) for (const s of st.src) delete marks[s.id]; // 全部打ち終わった。次の周は、しおりなしから
    else if (was.id !== m.id) marks[was.id] = { done: true, n: 0, s: '', k: 0, r: 1, t: t - 1 };
    marks[m.id] = { n: m.n, s: m.s, k: m.k, r: m.r, t };
    saveMarks();
  }
  const percent = r => `${Math.min(99, Math.max(1, Math.round(r * 100)))}%`;
  function drawStart() {
    const p = place(), on = !!p;
    $('#start-top').hidden = !on; $('#start').classList.toggle('from', on);
    $('#start b').textContent = p?.n ? '続きから' : 'はじめる';
    $('#start small').textContent = !on ? '' : p.n ? [p.name, percent(p.m.r), `「${p.m.s.slice(p.m.k, p.m.k + 12)}…」`].filter(Boolean).join('　') : `${p.name}　から`;
  }
  async function readerFor(texts) {
    if (!texts.some(Text.needsReader)) return { reader: null };
    const web = location.protocol !== 'file:';
    try { return { reader: await Text.loadReader((i, n) => { if (web && i < n) status.textContent = `読みの辞書を受信しています… ${i} / ${n}（初回だけ時間がかかります）`; }) }; } catch (e) { console.error(e); return { reader: null, failed: true }; }
  }

  async function analyze() {
    const me = ++job, text = box.value, notes = [];
    if (lib) { sync(); keep.set('library', lib); } else { store.text = text; save(); }
    drawStart();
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

  // はじめる直前に呼ぶ。打てる状態の Stream か、打てないときは null を返す。
  // from は 'mark'（しおりから。なければ先頭から）か 'top'（先頭から）か、しおりそのもの（Stream.mark）
  async function prepare(from = 'mark') {
    clearTimeout(debounce);
    ready = analyze();
    await ready;
    const src = sources();
    if (src && !src.length) { toast('打つファイルを1つ以上選んでください'); return null; }
    const { reader } = src ? await readerFor(src.map(s => s.text)) : { reader: null };
    let at = from === 'mark' ? place(src) : null;
    if (src && from?.id !== undefined) { const file = src.findIndex(s => s.id === from.id), n = file < 0 ? -1 : Stream.find(src[file].text, from); if (n >= 0) at = { file, n }; }
    const st = new Stream(src, { punct: store.opts.punct, reader, fixes: store.fixes }, at);
    st.hold = !at && !!place(src);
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
    $('#open').textContent = lib ? 'ファイルを追加' : 'ファイルを開く'; $('#open-dir').textContent = lib ? 'フォルダを追加' : 'フォルダを開く';
    $('#clear').textContent = undo ? '元に戻す' : lib ? 'すべて消す' : '空にする';
    $('#files').hidden = !lib;
    $('#sheet').classList.toggle('lib', !!lib);
    if (!lib) return;
    $('#files-name').textContent = Shelf.title(lib);
    $('#files ul').replaceChildren(...lib.files.map((f, i) => {
      const m = marks[f.path], name = Shelf.label(lib, f.path), c = el('input'), b = el('button', i === lib.sel ? 'on' : '', el('span', '', name), m?.done ? el('small', 'read', '済') : m?.n ? el('small', 'read', percent(m.r)) : el('small', '', `${fmt(f.text.length)}字`));
      b.style.setProperty('--read', m?.done ? 1 : m?.n ? m.r : 0);
      c.type = 'checkbox'; c.checked = f.on; c.setAttribute('aria-label', `${name} を打つ`);
      c.onchange = () => { f.on = c.checked; changed(); };
      b.type = 'button'; b.title = `${f.path}（${fmt(f.text.length)}字）`;
      b.onclick = () => { sync(); lib.sel = i; open(); };
      return el('li', '', c, b);
    }));
    const bad = $('#files-bad'), n = lib.skipped.length;
    bad.hidden = !n;
    bad.querySelector('summary').textContent = `読めなかったファイル ${n}`;
    bad.querySelector('div').replaceChildren(...lib.skipped.slice(0, 200).map(s => el('p', '', el('b', '', s.path), ` ${s.why}`)));
  }
  // 選んでいるファイルを表示して、一覧を描き直す
  function open() { box.value = lib ? lib.files[lib.sel].text : store.text; box.scrollTop = 0; drawLib(); document.querySelector('#files li button.on')?.scrollIntoView({ block: 'nearest' }); changed(); }
  const shift = d => () => { sync(); lib = Shelf.move(lib, lib.sel, d); open(); };
  $('#file-up').onclick = shift(-1);
  $('#file-down').onclick = shift(1);
  $('#file-del').onclick = () => { sync(); undo = { lib }; lib = Shelf.remove(lib, lib.sel); if (!lib) { keep.set('library', null); store.text = ''; } open(); };
  $('#file-from').onclick = () => {
    const f = lib.files[lib.sel], m = marks[f.path];
    f.on = true; marks[f.path] = { ...(m && !m.done ? m : { n: 0, s: '', k: 0, r: 0 }), t: Date.now() };
    saveMarks(); open();
    toast(`次は「${Shelf.label(lib, f.path)}」${marks[f.path].n ? 'の続き' : ''}から打ちます`);
  };
  const setAll = on => { lib.files.forEach(f => { f.on = on; }); drawLib(); changed(); };
  $('#files-all').onclick = () => setAll(true);
  $('#files-none').onclick = () => setAll(false);

  // いまの一覧に足す。テキスト欄に書いた文章があれば、打たない状態で一覧に残す
  function shelve(items, skipped) {
    const text = box.value;
    undo = null; sync();
    if (!lib && text.trim() && text !== EXAMPLE) {
      lib = Shelf.add(null, [{ path: Shelf.PASTED, text }]); lib.files[0].on = false;
      if (marks['']) { marks[Shelf.PASTED] = marks['']; delete marks['']; saveMarks(); }
    }
    lib = Shelf.add(lib, items, skipped);
    open();
  }

  let boot = null; // 前に開いた一覧を読み終える約束。それより先に足すと、上書きしてしまう
  let loading = 0, undo = null; // undo は、消す前の { lib, text }
  async function load(listP) {
    const me = ++loading;
    clearTimeout(debounce); job++;
    status.textContent = '読み込んでいます…';
    document.body.classList.add('loading');
    let list = [], res = { items: [], skipped: [] };
    try {
      list = await listP;
      await boot;
      res = await Files.read(list, (i, n, path) => { if (me === loading) status.textContent = `読み込んでいます… ${i + 1} / ${n}　${path}`; });
    } catch (e) { console.error(e); toast('読み込めませんでした'); }
    if (me !== loading) return;
    document.body.classList.remove('loading');
    const { items, skipped } = res;
    if (!items.length) {
      toast(skipped.length === 1 ? `${skipped[0].path}：${skipped[0].why}` : list.length ? '文字を読み取れるファイルがありませんでした' : 'ファイルがありませんでした', 6000);
      changed();
      return;
    }
    const n = lib?.files.length || 0;
    shelve(items, skipped);
    const bad = lib.skipped.filter(x => [...items, ...skipped].some(y => y.path === x.path)).length;
    toast(`${n ? `ファイルを追加しました。全部で${lib.files.length}ファイル` : `${lib.files.length}ファイルを読み込みました`}${bad ? `（${bad}ファイルは読めませんでした）` : ''}`);
  }

  // ---- つなぎ込み ----
  box.addEventListener('input', () => { if (undo) { undo = null; drawLib(); } changed(); });
  $('#clear').onclick = () => {
    if (undo) { if (undo.lib) lib = undo.lib; else store.text = undo.text; undo = null; } else { sync(); undo = { lib, text: box.value }; lib = null; store.text = ''; keep.set('library', null); }
    open(); box.focus();
  };
  $('#sample').onclick = () => { if (lib) shelve([{ path: Shelf.SAMPLE, text: EXAMPLE }], []); else { undo = null; store.text = EXAMPLE; open(); } };
  for (const [btn, input] of [['#open', '#file'], ['#open-dir', '#dir']]) {
    $(btn).onclick = () => $(input).click();
    $(input).onchange = e => { const list = Files.fromInput(e.target.files); e.target.value = ''; if (list.length) load(list); };
  }
  const onTitle = () => document.body.dataset.screen === 'title';
  const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
  addEventListener('dragover', e => { if (!hasFiles(e)) return; e.preventDefault(); if (onTitle()) document.body.classList.add('drag'); });
  addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('drag'); });
  addEventListener('drop', e => { if (!hasFiles(e)) return; e.preventDefault(); document.body.classList.remove('drag'); if (onTitle()) load(Files.fromDrop(e.dataTransfer)); });

  const init = () => (boot = restore());
  async function restore() {
    box.value = store.text;
    lib = Shelf.upgrade(await keep.get('library'));
    if (lib) box.value = lib.files[lib.sel].text;
    drawLib();
    ready = analyze();
  }

  // ゲームからタイトルへ戻ったとき。打ったぶんだけ、しおりが進んでいる
  const refresh = () => { drawLib(); drawStart(); };

  Dopa.Source = { init, prepare, changed, refresh, bookmark, Stream };
})();
