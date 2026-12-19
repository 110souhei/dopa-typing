// ファイルやフォルダから文章を取り出す。拡張子ではなく中身で見分ける。
//   read([{path, file}]) → {items: [{path, text}], skipped: [{path, why}]}
(() => {
  'use strict';
  const Dopa = (globalThis.Dopa ??= {});

  const MAX_FILES = 1000, MAX_CHARS = 3e6, MAX_BYTES = 80e6, MAX_TEXT_BYTES = 20e6;
  const HIDDEN = /(^|\/)(\.|~\$|__MACOSX\/|node_modules\/|Thumbs\.db$|desktop\.ini$)/i;
  const MEDIA = /\.(png|jpe?g|gif|webp|bmp|ico|svg|heic|avif|tiff?|psd|ai|mp3|wav|ogg|m4a|flac|aac|mp4|mov|avi|mkv|webm|exe|dll|so|bin|iso|woff2?|ttf|otf|class|pyc|sqlite|db)$/i;
  class Skip extends Error {}

  // ---- 文字コード ----
  const tryDecode = (bytes, enc) => { try { return new TextDecoder(enc, { fatal: true }).decode(bytes); } catch { return null; } };
  function decode(bytes) {
    const [a, b] = bytes;
    if (a === 0xff && b === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
    if (a === 0xfe && b === 0xff) return new TextDecoder('utf-16be').decode(bytes);
    const head = bytes.subarray(0, 4096);
    let odd = 0, even = 0, esc = false;
    head.forEach((c, i) => { if (!c) i % 2 ? odd++ : even++; if (c === 0x1b && (head[i + 1] === 0x24 || head[i + 1] === 0x28)) esc = true; });
    if (odd + even) { // 印の付いていない UTF-16 か、文字でないデータ
      const enc = odd > even * 4 ? 'utf-16le' : even > odd * 4 ? 'utf-16be' : null;
      const t = enc && head.length > 8 && (odd + even) / head.length > 0.04 ? tryDecode(bytes, enc) : null;
      if (!t || isBinary(t)) throw new Skip('文字のデータではありません');
      return t;
    }
    if (esc) { const t = tryDecode(bytes, 'iso-2022-jp'); if (t) return t; }
    const utf8 = tryDecode(bytes, 'utf-8');
    if (utf8 !== null) return utf8;
    const score = t => (t === null ? -1 : (t.match(/[ぁ-んァ-ヶ、。一-龠]/g) || []).length - 3 * (t.match(/[\uff61-\uff9f\ue000-\uf8ff]/g) || []).length);
    const sj = tryDecode(bytes, 'shift_jis'), eu = tryDecode(bytes, 'euc-jp');
    if (sj === null && eu === null) return new TextDecoder('utf-8').decode(bytes);
    return score(eu) > score(sj) ? eu : sj;
  }
  function isBinary(t) {
    const s = t.slice(0, 8000), bad = (s.match(/[\0-\x08\x0e-\x1a\x1c-\x1f\ufffd]/g) || []).length;
    return bad > s.length * 0.02 || (bad > 0 && s.length < 50 && bad * 4 > s.length);
  }

  // ---- HTML / XML ----
  const squeeze = s => s.replace(/[ \t\u3000]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  // ルビは「｜漢字《かんじ》」にして、書いてある読みをそのまま生かす
  const ruby = (base, rt) => (base && /^[ぁ-ゖァ-ヺー]+$/.test(rt) ? `｜${base}《${rt}》` : base);
  const BLOCK = /^(p|div|section|article|header|footer|main|h[1-6]|li|ul|ol|dl|dt|dd|tr|table|blockquote|pre|figure|figcaption|hr|form|aside|nav)$/;
  function fromHtml(src) {
    const body = new DOMParser().parseFromString(src, 'text/html').body; // 解析するだけで、スクリプトは動かない
    let out = '';
    const walk = (n, pre) => {
      if (n.nodeType === 3) { out += pre ? n.data : n.data.replace(/\s+/g, ' ').replace(/([^\x00-\x7f]) (?=[^\x00-\x7f])/g, '$1'); return; }
      if (n.nodeType !== 1) return;
      const tag = n.localName;
      if (/^(script|style|noscript|template|svg|math|head|iframe|select|textarea)$/.test(tag)) return;
      if (tag === 'br') { out += '\n'; return; }
      if (tag === 'ruby') {
        const rt = [...n.querySelectorAll('rt')].map(x => x.textContent).join('').trim(), c = n.cloneNode(true);
        c.querySelectorAll('rt,rp,rtc').forEach(x => x.remove());
        out += ruby(c.textContent.trim(), rt);
        return;
      }
      const block = BLOCK.test(tag);
      if (block && !/\n\s*$/.test(out)) out += '\n';
      for (const c of n.childNodes) walk(c, pre || tag === 'pre');
      if (block) out += '\n'; else if (tag === 'td' || tag === 'th') out += ' ';
    };
    if (body) walk(body, false);
    return squeeze(out.replace(/\n +/g, '\n'));
  }
  const parseXml = s => {
    const d = new DOMParser().parseFromString(s, 'application/xml');
    if (d.querySelector('parsererror')) throw new Skip('中身が壊れているようです');
    return d;
  };
  const byName = (n, name) => [...n.getElementsByTagNameNS('*', name)];
  // Word / PowerPoint / OpenDocument の本文をたどる
  function fromOfficeXml(root, loose) {
    let out = '';
    const walk = n => {
      if (n.nodeType === 3) { if (loose) out += n.data; return; }
      if (n.nodeType !== 1) return;
      switch (n.localName) {
        case 'Fallback': case 'del': case 'delText': case 'instrText': case 'pPr': case 'rPr': case 'annotation': case 'tracked-changes': case 'note': return;
        case 't': out += n.textContent; return;
        case 'tab': case 's': out += ' '; return;
        case 'br': case 'cr': case 'line-break': out += '\n'; return;
        case 'ruby': {
          const pick = (...names) => names.flatMap(x => byName(n, x)).map(x => (loose ? x.textContent : byName(x, 't').map(t => t.textContent).join(''))).join('');
          out += ruby(pick('rubyBase', 'ruby-base'), pick('rt', 'ruby-text'));
          return;
        }
      }
      for (const c of n.childNodes) walk(c);
      if (n.localName === 'p' || n.localName === 'h') out += '\n';
    };
    walk(root);
    return squeeze(out);
  }

  // ---- ZIP（docx / pptx / xlsx / odt / epub の入れ物）----
  function openZip(bytes) {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let e = bytes.length - 22;
    while (e >= 0 && e > bytes.length - 66000 && v.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0 || v.getUint32(e, true) !== 0x06054b50) throw new Skip('中身が壊れているようです');
    const files = new Map();
    let p = v.getUint32(e + 16, true);
    for (let i = v.getUint16(e + 10, true); i > 0 && v.getUint32(p, true) === 0x02014b50; i--) {
      const nl = v.getUint16(p + 28, true);
      files.set(new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nl)), {
        locked: v.getUint16(p + 8, true) & 1, method: v.getUint16(p + 10, true), size: v.getUint32(p + 20, true), full: v.getUint32(p + 24, true), at: v.getUint32(p + 42, true) });
      p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    }
    return {
      names: [...files.keys()],
      async text(name) {
        const f = files.get(name);
        if (!f) return null;
        if (f.locked) throw new Skip('パスワードが付いています');
        if (f.full > MAX_BYTES) throw new Skip('大きすぎます');
        const from = f.at + 30 + v.getUint16(f.at + 26, true) + v.getUint16(f.at + 28, true), raw = bytes.subarray(from, from + f.size);
        if (f.method === 0) return new TextDecoder().decode(raw);
        if (f.method !== 8) throw new Skip('対応していない圧縮形式です');
        return new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
      },
    };
  }
  // 名前の順。数字は大きさで並べる（2 → 10、二章 → 三章 → 十章、上巻 → 中巻 → 下巻）
  const kanjiNumber = s => { let n = 0, d = 0; for (const c of s) { const unit = { 十: 10, 百: 100, 千: 1000 }[c]; if (unit) { n += (d || 1) * unit; d = 0; } else d = d * 10 + '〇一二三四五六七八九'.indexOf(c); } return n + d; };
  const sortKey = s => s.replace(/[〇一二三四五六七八九十百千]+/g, kanjiNumber).replace(/[上中下](?=[巻編篇部.．）)]|$)/g, c => '上中下'.indexOf(c) + 1);
  const natural = (a, b) => sortKey(a).localeCompare(sortKey(b), 'ja', { numeric: true }) || a.localeCompare(b, 'ja');
  async function fromZip(bytes) {
    const zip = openZip(bytes), has = n => zip.names.includes(n);
    if (has('word/document.xml')) return fromOfficeXml(parseXml(await zip.text('word/document.xml')).documentElement);
    if (has('ppt/presentation.xml')) {
      const out = [];
      for (const n of zip.names.filter(x => /^ppt\/slides\/slide\d+\.xml$/.test(x)).sort(natural)) out.push(fromOfficeXml(parseXml(await zip.text(n)).documentElement));
      return squeeze(out.join('\n\n'));
    }
    if (has('xl/workbook.xml')) {
      const ss = await zip.text('xl/sharedStrings.xml');
      const runs = n => byName(n, 't').filter(t => t.parentNode.localName !== 'rPh').map(t => t.textContent).join('');
      const shared = ss ? byName(parseXml(ss), 'si').map(runs) : [], out = [];
      for (const n of zip.names.filter(x => /^xl\/worksheets\/sheet\d+\.xml$/.test(x)).sort(natural)) {
        for (const row of byName(parseXml(await zip.text(n)), 'row')) {
          const cells = byName(row, 'c').map(c => {
            const val = byName(c, 'v')[0]?.textContent ?? '';
            return c.getAttribute('t') === 's' ? shared[+val] ?? '' : c.getAttribute('t') === 'inlineStr' ? runs(c) : val;
          }).filter(x => x.trim());
          if (cells.length) out.push(cells.join(' '));
        }
      }
      return squeeze(out.join('\n'));
    }
    if (has('META-INF/container.xml') && !has('content.xml')) { // EPUB：背表紙（spine）の順に読む
      const opfPath = byName(parseXml(await zip.text('META-INF/container.xml')), 'rootfile')[0]?.getAttribute('full-path');
      const opf = opfPath && parseXml(await zip.text(opfPath)), out = [];
      if (!opf) throw new Skip('中身が壊れているようです');
      const href = Object.fromEntries(byName(opf, 'item').map(i => [i.getAttribute('id'), i.getAttribute('href')]));
      for (const r of byName(opf, 'itemref')) {
        const u = new URL(href[r.getAttribute('idref')] || '', 'http://x/' + opfPath), html = await zip.text(decodeURIComponent(u.pathname.slice(1)));
        if (html) out.push(fromHtml(html));
      }
      return squeeze(out.join('\n\n'));
    }
    if (has('content.xml')) return fromOfficeXml(byName(parseXml(await zip.text('content.xml')), 'body')[0], true);
    throw new Skip('圧縮ファイルです。展開してからフォルダごと開いてください');
  }

  // ---- RTF ----
  function fromRtf(src) {
    const IGNORE = /^(fonttbl|colortbl|stylesheet|info|pict|header|footer|generator|themedata|listtable|listoverridetable|datastore|latentstyles|xmlnstbl|object)$/;
    let out = '', hex = [], uc = 1, skip = 0;
    const stack = [];
    let mute = false;
    const cp = /\\ansicpg932|\\fcharset128/.test(src) ? 'shift_jis' : 'windows-1252';
    const flush = () => { if (hex.length) { if (!mute) out += new TextDecoder(cp).decode(Uint8Array.from(hex)); hex = []; } };
    const re = /\\'([0-9a-f]{2})|\\u(-?\d+) ?|\\([a-z]+)(-?\d+)? ?|\\([^a-z])|([{}])|[\r\n]+|([^\\{}\r\n]+)/gi;
    for (const m of src.matchAll(re)) {
      if (m[1]) { if (skip) skip--; else hex.push(parseInt(m[1], 16)); continue; }
      flush();
      if (m[2]) { if (!mute) out += String.fromCharCode((+m[2] + 65536) % 65536); skip = uc; continue; }
      if (m[3]) {
        if (m[3] === 'uc') uc = +m[4];
        else if (IGNORE.test(m[3])) mute = true;
        else if (!mute && /^(par|line|row|page)$/.test(m[3])) out += '\n';
        else if (!mute && /^(tab|cell)$/.test(m[3])) out += ' ';
      } else if (m[5]) { if (m[5] === '*') mute = true; else if (!mute && '\\{}'.includes(m[5])) out += m[5]; }
      else if (m[6] === '{') stack.push([mute, uc]);
      else if (m[6] === '}') { [mute, uc] = stack.pop() || [false, 1]; skip = 0; }
      else if (m[7] && !mute) { out += m[7].slice(skip); skip = Math.max(0, skip - m[7].length); }
    }
    flush();
    return squeeze(out);
  }

  // ---- PDF（pdf.js。PDF を開いたときだけ読み込む）----
  let pdfLib = null;
  const loadPdf = () => (pdfLib ??= (async () => {
    for (const f of ['pdf.min.js', 'pdf.worker.min.js', 'cmaps.js']) await Dopa.Text.injectScript('lib/pdf/' + f);
    return globalThis.pdfjsLib;
  })().catch(e => { pdfLib = null; throw e; }));
  class CMaps {
    async fetch({ name }) {
      const b64 = DopaCMaps[name];
      if (!b64) throw new Error('CMap ' + name);
      return { cMapData: Dopa.Text.fromBase64(b64), compressionType: 1 };
    }
  }
  async function fromPdf(bytes) {
    const lib = await loadPdf();
    lib.GlobalWorkerOptions.workerSrc = 'lib/pdf/pdf.worker.min.js';
    // isEvalSupported: false … PDF に仕込まれたコードを実行させないための設定。外さないこと
    const task = lib.getDocument({ data: bytes, isEvalSupported: false, disableFontFace: true, enableXfa: false, useWorkerFetch: false, CMapReaderFactory: CMaps, cMapUrl: 'x/', cMapPacked: true, verbosity: 0 });
    let pdf;
    try { pdf = await task.promise; } catch (e) { throw new Skip(e.name === 'PasswordException' ? 'パスワードが付いています' : 'PDFとして開けませんでした'); }
    const pages = [];
    let size = 0;
    for (let i = 1; i <= pdf.numPages && size < MAX_CHARS; i++) {
      const page = await pdf.getPage(i), { items } = await page.getTextContent();
      let line = '';
      const lines = [];
      for (const it of items) { line += it.str ?? ''; if (it.hasEOL) { lines.push(line); line = ''; } }
      lines.push(line);
      pages.push(unwrap(lines)); size += pages.at(-1).length;
      page.cleanup();
    }
    task.destroy();
    const text = squeeze(pages.join('\n'));
    if (!text) throw new Skip('文字が入っていないPDFです（画像だけのPDF）');
    return text;
  }
  // PDF は行の折り返しごとに切れているので、文の途中の改行をつなぎ直す
  function unwrap(lines) {
    const ls = lines.map(l => l.trim()).filter(l => l && !/^[-–—\s\d/]{1,9}$/.test(l)); // ページ番号だけの行は除く
    const wide = l => [...l].reduce((a, c) => a + (c > '\u00ff' ? 2 : 1), 0); // 全角は2、半角は1と数えた行の長さ
    const long = Math.max(0, ...ls.map(wide)) * 0.72;
    let out = '';
    ls.forEach((l, i) => {
      out += l;
      const next = ls[i + 1];
      if (next === undefined) return;
      const goesOn = wide(l) >= long && l.length > 8 && !/[。．.!?！？」』:：]$/.test(l) && !/^[・●■□◆○◯※\-*]/.test(next);
      out += !goesOn ? '\n' : /[!-~]$/.test(l) && /^[!-~]/.test(next) ? ' ' : '';
    });
    return out;
  }

  // ---- ここから入口 ----
  async function extract(path, file) {
    if (MEDIA.test(path)) throw new Skip('文字のデータではありません');
    if (file.size > MAX_BYTES) throw new Skip('大きすぎます');
    if (!file.size) throw new Skip('空のファイルです');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const magic = String.fromCharCode(...bytes.subarray(0, 8));
    if (magic.startsWith('PK\x03\x04')) return fromZip(bytes);
    if (magic.startsWith('%PDF')) return fromPdf(bytes);
    if (magic.startsWith('\xd0\xcf\x11\xe0')) throw new Skip('古いOffice形式かパスワード付きです。新しい形式（.docx など）で保存し直すと読めます');
    if (bytes.length > MAX_TEXT_BYTES) throw new Skip('大きすぎます');
    const text = decode(bytes);
    if (isBinary(text)) throw new Skip('文字のデータではありません');
    if (text.startsWith('{\\rtf')) return fromRtf(text);
    if (/\.(x?html?|xht)$/i.test(path)) return fromHtml(text);
    if (/\.(srt|vtt)$/i.test(path)) return squeeze(text.replace(/\r/g, '').replace(/^(WEBVTT.*|\d+|.*-->.*)$/gm, '').replace(/<[^>]+>/g, ''));
    return text.replace(/^\ufeff/, '');
  }

  async function read(list, progress = () => {}) {
    const items = [], skipped = [];
    const todo = list.filter(x => !HIDDEN.test(x.path)).sort((a, b) => natural(a.path, b.path));
    let chars = 0;
    for (let i = 0; i < todo.length; i++) {
      const { path, file } = todo[i];
      if (i % 5 === 0 || file.size > 2e5) { progress(i, todo.length, path); await new Promise(r => setTimeout(r)); }
      try {
        if (items.length >= MAX_FILES || chars >= MAX_CHARS) throw new Skip('読み込める量を超えました');
        const text = await extract(path, file);
        if (!text.trim()) throw new Skip('文字が入っていません');
        chars += text.length;
        items.push({ path, text });
      } catch (e) {
        if (!(e instanceof Skip)) console.warn(path, e);
        skipped.push({ path, why: e instanceof Skip ? e.message : '読み取れませんでした' });
      }
    }
    return { items, skipped };
  }

  const fromInput = files => [...files].map(file => ({ path: file.webkitRelativePath || file.name, file }));

  // ドロップされたものをファイルの一覧にする。フォルダは中までたどる。
  // （ドロップの情報はイベントの間しか読めないので、await より先に全部受け取っておく）
  async function fromDrop(dt) {
    const got = [...dt.items].filter(i => i.kind === 'file').map(i => ({ handle: i.getAsFileSystemHandle?.().catch(() => null), entry: i.webkitGetAsEntry?.(), file: i.getAsFile() }));
    const out = [];
    const full = () => out.length >= MAX_FILES * 4;
    const viaHandle = async (h, base) => {
      const path = base + h.name;
      if (full() || HIDDEN.test(path + (h.kind === 'directory' ? '/' : ''))) return;
      if (h.kind === 'file') out.push({ path, file: await h.getFile() });
      else for await (const c of h.values()) await viaHandle(c, path + '/');
    };
    const viaEntry = async (e, base) => {
      const path = base + e.name;
      if (full() || HIDDEN.test(path + (e.isDirectory ? '/' : ''))) return;
      if (e.isFile) { out.push({ path, file: await new Promise((res, rej) => e.file(res, rej)) }); return; }
      const rd = e.createReader();
      for (;;) { const part = await new Promise((res, rej) => rd.readEntries(res, rej)); if (!part.length) break; for (const c of part) await viaEntry(c, path + '/'); }
    };
    for (const g of got) {
      const h = await g.handle;
      if (h) await viaHandle(h, ''); else if (g.entry?.isDirectory) await viaEntry(g.entry, ''); else if (g.file) out.push({ path: g.file.name, file: g.file });
    }
    return out;
  }

  Dopa.Files = { natural, read, fromInput, fromDrop, decode, fromRtf, unwrap };
})();
