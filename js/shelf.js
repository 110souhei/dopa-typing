// 開いたテキストファイルの一覧（足す・並べ替える・消す）。画面には触らず、いつも新しい一覧を返す。
(() => {
  'use strict';
  const Dopa = (globalThis.Dopa ??= {});
  const MAX_FILES = 1000, MAX_CHARS = 3e6;
  const PASTED = '貼り付けた文章', SAMPLE = '例文'; // ファイルではないもの。フォルダの名前を決めるときは数えない

  const index = (lib, path) => (lib ? lib.files.findIndex(f => f.path === path) : -1);

  // 一覧に足す。同じ場所のファイルがもうあれば、中身だけ入れ替える
  function add(lib, items, skipped = []) {
    const files = [...(lib?.files || [])], where = new Map(files.map((f, i) => [f.path, i])), over = [];
    let chars = files.reduce((n, f) => n + f.text.length, 0), first = -1;
    for (const { path, text } of items) {
      const i = where.get(path) ?? files.length, rest = chars - (files[i]?.text.length || 0);
      if (i >= MAX_FILES || rest + text.length > MAX_CHARS) { over.push({ path, why: '読み込める量を超えました' }); continue; }
      files[i] = { path, text, on: true };
      where.set(path, i); chars = rest + text.length;
      if (first < 0) first = i;
    }
    if (!files.length) return null;
    const fresh = [...skipped, ...over], seen = new Set([...items, ...fresh].map(x => x.path));
    return { v: 2, files, skipped: [...(lib?.skipped || []).filter(x => !seen.has(x.path)), ...fresh], sel: first < 0 ? lib?.sel || 0 : first };
  }

  // 前の版で保存した一覧を、いまの形にする。前の版は、フォルダの名前をパスから切り取っていた
  function upgrade(old) {
    if (!old?.files?.length) return null;
    if (old.v === 2) return old;
    const head = old.name && old.name !== '開いたファイル' ? old.name + '/' : '', put = x => ({ ...x, path: head + x.path });
    return { v: 2, files: old.files.map(put), skipped: (old.skipped || []).map(put), sel: Math.min(Math.max(0, old.sel | 0), old.files.length - 1) };
  }

  // 全部が同じフォルダの中なら「フォルダ/」、ちがえば空
  function root(lib) {
    const paths = [...lib.files, ...lib.skipped].map(x => x.path).filter(p => p !== PASTED && p !== SAMPLE);
    const head = paths[0]?.includes('/') ? paths[0].slice(0, paths[0].indexOf('/') + 1) : '';
    return head && paths.every(p => p.startsWith(head)) ? head : '';
  }
  const title = lib => root(lib).slice(0, -1) || '打つファイル';
  const label = (lib, path) => { const r = root(lib); return path.startsWith(r) ? path.slice(r.length) : path; };

  // i 番目を d だけずらす。選んでいるファイルは変わらない
  function move(lib, i, d) {
    const files = [...lib.files], to = i + d;
    if (!files[i] || !files[to]) return lib;
    const now = files[lib.sel];
    files.splice(to, 0, ...files.splice(i, 1));
    return { ...lib, files, sel: files.indexOf(now) };
  }
  function remove(lib, i) {
    const files = lib.files.filter((_, k) => k !== i);
    if (!files.length) return null;
    return { ...lib, files, sel: Math.min(lib.sel - (i < lib.sel ? 1 : 0), files.length - 1) };
  }

  Dopa.Shelf = { PASTED, SAMPLE, add, upgrade, root, title, label, move, remove, index };
})();
