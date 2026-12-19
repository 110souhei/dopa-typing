// 画面まわりの共通部品と、設定・記録の保存。
(() => {
  'use strict';
  const Dopa = (globalThis.Dopa ??= {});
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids.filter(k => k !== undefined && k !== null)); return e; };
  const fmt = n => Math.round(n).toLocaleString('ja-JP');
  const mmss = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

  // デバッグモード（URL に ?debug）。記録と設定は別に保存するので、ふだんの自己ベストや図鑑には影響しない
  const DEV = Dopa.DEV = new URLSearchParams(location.search).has('debug');
  if (!DEV && (location.protocol === 'file:' || /^(localhost|127\.0\.0\.1)$/.test(location.hostname))) addEventListener('keydown', e => { if (e.key === 'F2') { e.preventDefault(); location.search = 'debug'; } });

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

  Dopa.UI = { $, $$, el, fmt, mmss, store, save, keep, toast, pulse };
})();
