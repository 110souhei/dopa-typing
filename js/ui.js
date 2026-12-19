// 画面まわりの共通部品と、設定・記録の保存。
(() => {
  'use strict';
  const Dopa = (globalThis.Dopa ??= {});
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids.filter(k => k !== undefined && k !== null)); return e; };
  const fmt = n => Math.round(n).toLocaleString('ja-JP');
  const mmss = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

  // デバッグモード（URL に ?debug）。手元で開いたときだけ使える。公開したページでは、?debug を付けても開かない。
  // 記録と設定は別に保存するので、ふだんの自己ベストや図鑑には影響しない
  const LOCAL = location.protocol === 'file:' || /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  const DEV = Dopa.DEV = LOCAL && new URLSearchParams(location.search).has('debug');
  if (LOCAL && !DEV) addEventListener('keydown', e => { if (e.key === 'F2') { e.preventDefault(); location.search = 'debug'; } });

  const KEY = DEV ? 'dopa-typing-debug' : 'dopa-typing';
  const saved = (() => { try { return JSON.parse(localStorage.getItem(KEY) || (DEV && localStorage.getItem('dopa-typing'))) || {}; } catch { return {}; } })();
  const store = {
    text: '', difficulty: 'auto', fixes: {}, best: {},
    dex: {}, // 図鑑：{ 項目ID: { n: 手に入れた回数, lv: 最高Lv } }
    ...saved,
    opts: { punct: true, caseSensitive: false, practice: false, calm: matchMedia('(prefers-reduced-motion: reduce)').matches, ...saved.opts },
    vol: { se: 0.7, bgm: 0.5, ...saved.vol },
  };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch { /* 保存できなくても遊べる */ } };

  // しおり：{ ファイルの場所（テキスト欄は空文字）: { n, s, k, r, done, t } }。文節を打つたびに書くので、設定とは別に置く
  const marks = (() => { try { return JSON.parse(localStorage.getItem(KEY + '-marks')) || {}; } catch { return {}; } })();
  function saveMarks() {
    const ids = Object.keys(marks);
    if (ids.length > 300) for (const id of ids.sort((a, b) => marks[a].t - marks[b].t).slice(0, ids.length - 300)) delete marks[id];
    try { localStorage.setItem(KEY + '-marks', JSON.stringify(marks)); } catch { /* 保存できなくても遊べる */ }
  }

  // 読み込んだフォルダは大きいので IndexedDB に置く
  const db = mode => new Promise((res, rej) => {
    const r = indexedDB.open(KEY, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onerror = () => rej(r.error);
    r.onsuccess = () => res(r.result.transaction('kv', mode).objectStore('kv'));
  });
  const done = q => new Promise((res, rej) => { q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
  const keep = {
    get: k => db('readonly').then(s => done(s.get(k))).catch(() => null),
    set: (k, v) => db('readwrite').then(s => done(v ? s.put(v, k) : s.delete(k))).catch(() => null),
  };

  let toastT = 0;
  function toast(msg, ms = 3200) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), ms); }
  function pulse(node, cls) { node.classList.remove(cls); void node.offsetWidth; node.classList.add(cls); }

  Dopa.UI = { $, $$, el, fmt, mmss, store, save, marks, saveMarks, keep, toast, pulse };
})();
