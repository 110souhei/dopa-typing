// 画面の切り替え・打鍵・HUD。World（ルール）と Renderer（絵）と Audio（音）をつなぐ。
(() => {
  'use strict';
  const { Romaji, World, Renderer, Audio, Source, Items, Preview, SPECIALS, STATS, UNIONS, LINES, RANK_AT, RANK_NAME, DIFFICULTY, WAVES, RANKS, SLOTS, tierColor, tierIndex } = Dopa;
  const { $, $$, el, fmt, mmss, store, save, toast, pulse } = Dopa.UI;

  const R = new Renderer($('#cv'));
  // デバッグモード（debug.js）と動作確認から使う入口。rate は時間の進む速さ、nudge は止めたまま進めるコマ数、awake は裏に回っても止めない、inset は右側のパネルの幅、curse はひとりのときに妨害を見せる係
  const D = Dopa.debug = { rate: 1, nudge: 0, awake: false, inset: 0, curse: null, get world() { return world; }, get matcher() { return matcher; }, get screen() { return screen; }, get cursor() { return cursor; }, get mark() { return (!vs && stream?.mark?.(cursor)) || null; } };
  let screen = 'title', world = null, stream = null, matcher = null;
  let cursor = 0, phraseMiss = false, phraseKeys = 0, started = false;
  let timeScale = 1, rampT = 0, slowT = 0, missMap = {}, swallowN = false;
  let notice = null, gained = [], fresh = []; // 画面に戻ったら知らせること
  let vs = null; // 対戦中なら、party.js の Match
  let kept = {}; // 対戦で、選ばずに閉じたカード
  const live = () => !!vs && /^(play|level|chest|keep|menu)$/.test(screen); // 対戦は、どの画面を開いていても進み続ける

  function show(name) { if (!/^(level|chest|dex)$/.test(name)) Preview.clear(); if (world) world.choosing = /^(level|chest|keep)$/.test(name); screen = name; document.body.dataset.screen = name; }
  const announcing = () => $('#banner').getAnimations().some(a => a.playState === 'running'); // 大きな知らせが出ている最中か
  function banner(main, sub = '', cls = '') {
    const b = $('#banner');
    b.className = '';
    b.replaceChildren(el('b', '', main), el('span', '', sub));
    void b.offsetWidth;
    b.className = 'on ' + cls;
  }

  // ================= タイトル画面 =================
  for (const id in DIFFICULTY) {
    const l = el('label'), i = el('input');
    i.type = 'radio'; i.name = 'diff'; i.value = id; i.checked = id === store.difficulty;
    i.onchange = () => { store.difficulty = id; save(); drawRecord(); };
    l.append(i, el('b', '', DIFFICULTY[id].name), el('small', '', DIFFICULTY[id].note));
    $('#diff').append(l);
  }
  $$('[data-opt]').forEach(i => {
    i.checked = store.opts[i.dataset.opt];
    i.onchange = () => { store.opts[i.dataset.opt] = i.checked; save(); R.calm = store.opts.calm; document.body.classList.toggle('calm', store.opts.calm); if (i.dataset.opt === 'punct') Source.changed(); };
  });
  $$('[data-vol]').forEach(i => {
    i.value = store.vol[i.dataset.vol];
    i.oninput = () => { store.vol[i.dataset.vol] = +i.value; $$(`[data-vol=${i.dataset.vol}]`).forEach(o => { o.value = i.value; }); Audio.init(); Audio.setVolume(store.vol); save(); if (i.dataset.vol === 'se') Audio.sfx.key(4, 0); };
  });
  R.calm = store.opts.calm; document.body.classList.toggle('calm', store.opts.calm);
  Audio.setVolume(store.vol);

  function drawRecord() {
    const b = store.best[store.difficulty], r = $('#record');
    r.replaceChildren(el('span', '', `自己ベスト（${DIFFICULTY[store.difficulty].name}）`), el('b', '', b ? fmt(b.score) : 'まだありません'));
    if (b) r.append(el('small', '', `${b.kpm}打/分・${mmss(b.time)}生存${b.clear ? '・クリア済み' : ''}`));
  }

  $('#start').onclick = () => begin();
  $('#start-top').onclick = () => begin('top');
  let starting = false;
  async function begin(from) { // from は Source.prepare と同じ
    if (starting) return;
    starting = true;
    Audio.init();
    $('#start').classList.add('busy');
    try {
      const st = await Source.prepare(from);
      if (st) startGame(st);
    } finally { starting = false; $('#start').classList.remove('busy'); }
  }

  // ================= ゲームの開始と終了 =================
  // st を渡さなければ、いまの文章でもう一度。top なら文章の先頭から、そうでなければ打っていた場所から
  function startGame(st = null, party = null, top = false) {
    vs = party; document.body.classList.toggle('vs', !!vs);
    document.activeElement?.blur(); // 入力欄から離れると IME が効かなくなり、そのまま打てる
    if (st) stream = st;
    else if (!stream.looping || top) { stream = new Source.Stream(stream.src, stream.opts); stream.hold = true; } // ランダムなら別の文章で
    else stream.start = (cursor + (matcher.done ? 1 : 0)) % (stream.len || Infinity);
    world = new World({ difficulty: vs ? 'auto' : store.difficulty, practice: !vs && store.opts.practice, versus: !!vs, rivals: vs?.rivals, emit: onEvent });
    R.reset(); R.resize();
    cursor = stream.start || 0; started = false; missMap = {}; timeScale = 1; rampT = 0; slowT = 0; acc = 0;
    notice = null; gained = []; fresh = []; kept = {}; chest = null;
    onEvent('gain', { type: 'weapon', id: 'shot', lv: 1, line: null }); gained = [];
    $('#strip').replaceChildren(); stripNodes.clear();
    $('#boss').hidden = true; document.body.classList.remove('fever');
    show('play'); // 幅を測るので、表示してから並べる
    setPhrase(cursor, true);
    drawSlots();
    Audio.startBgm(); Audio.mood(0, false); Audio.unduck();
    if (!vs) banner('打てばはじまる', (stream.at(cursor).first ? '' : 'しおりの続きから　') + (stream.at(cursor).ascii ? 'IMEはオフで' : 'ローマ字入力・IMEはオフで'), 'hold');
  }
  function finish(clear) {
    const s = world.stats, kpm = world.t > 1 ? Math.round((s.keys / world.t) * 60) : 0;
    const accu = s.keys + s.misses ? (s.keys / (s.keys + s.misses)) * 100 : 100;
    const best = store.best[world.difficulty], record = !world.practice && s.score > (best?.score || 0);
    if (record) store.best[world.difficulty] = { score: s.score, kpm, time: Math.round(world.t), clear: clear || !!best?.clear };
    else if (clear && best && !world.practice) best.clear = true;
    save();
    $('#result h2').textContent = clear ? '校了!' : 'ゲームオーバー';
    $('#result').classList.toggle('win', clear);
    $('#result .rank').replaceChildren(el('span', '', 'あなたは'), el('b', '', RANKS.find(r => kpm * Math.min(1, accu / 95) >= r[0])[1]), ...(record ? [el('em', '', '自己ベスト更新！')] : []));
    const dl = $('#result dl'); dl.replaceChildren();
    const rows = [['スコア', fmt(s.score)], ['速さ', `${kpm}打/分`], ['正確率', accu.toFixed(1) + '%'], ['最大コンボ', fmt(s.maxCombo)],
      ['生存時間', mmss(world.t)], ['撃破', fmt(s.kills)], ['打鍵数', fmt(s.keys)], [stream.looping ? '周回' : '打ち切った文章', stream.looping ? `${s.loops}周` : `${s.loops}本`]];
    for (const [k, v] of rows) { const d = el('div'); const [, num, unit] = v.match(/^([\d.,:]+)(.*)$/), dd = el('dd', '', num);
      if (unit) dd.append(el('small', '', unit));
      d.append(el('dt', '', k), dd); dl.append(d); }
    const weak = Object.entries(missMap).sort((a, b) => b[1] - a[1]).slice(0, 5), wb = $('#weak');
    wb.replaceChildren();
    if (weak.length) { wb.append(el('span', '', 'よく間違えたキー')); for (const [k, n] of weak) { const c = el('kbd', '', k === ' ' ? '空白' : k.toUpperCase()); c.append(el('small', '', `${n}回`)); wb.append(c); } }
    $('#newdex').replaceChildren(...(fresh.length ? [el('span', '', '図鑑に新しく登録'), ...fresh.map(n => el('b', '', n))] : []));
    $('#endless').hidden = !clear;
    $('#again span').textContent = stream.looping ? '続きから もう一度' : 'もう一度'; $('#again-top').hidden = !stream.looping;
    Audio.duck(9999); Audio.mood(0.2, false);
    show('result'); lockInput(700);
  }
  function toTitle() { world = null; vs = null; started = false; document.body.classList.remove('fever', 'vs'); Audio.stopBgm(); R.reset(); show('title'); drawRecord(); Source.refresh(); $('#banner').className = ''; }

  // ================= 打鍵 =================
  const nextKeysOf = i => Romaji.firstKeys(stream.at(i).phrase.r);
  function setPhrase(i, instant) {
    cursor = i; phraseMiss = false; phraseKeys = 0;
    const it = stream.at(i);
    matcher = new Romaji.Matcher(it.phrase.r, { caseSensitive: vs ? vs.rule.caseSensitive : store.opts.caseSensitive, nextFirst: nextKeysOf(i + 1) });
    layoutStrip(instant); drawKeys();
    $('#docbar i').style.width = `${it.at * 100}%`;
    if (stream.files > 1) {
      put('#docname', `${it.name}　${it.file + 1} / ${stream.files}`);
      if (it.first && i) pulse($('#docname'), 'bump');
    } else put('#docname', '');
  }
  function type(ch) {
    if (world.state !== 'run' || (vs && !started)) return;
    if (!started) { started = true; $('#banner').className = ''; banner(WAVES[0].name, '文字化けを近づけるな'); Audio.mood(0.15, false); }
    if (swallowN && ch.toLowerCase() === 'n' && !matcher.typed) { swallowN = false; return; }
    swallowN = false;
    const want = matcher.nextKey;
    if (!matcher.input(ch)) {
      const k = want.toLowerCase();
      missMap[k] = (missMap[k] || 0) + 1;
      phraseMiss = true;
      world.miss(); drawKeys(); pulse($('#keys'), 'bad');
      return;
    }
    world.hitKey(ch);
    Audio.sfx.key(phraseKeys++, world.combo);
    if (world.state !== 'run') return;
    if (!matcher.done) { drawUnits(); drawKeys(); return; }

    const it = stream.at(cursor);
    swallowN = matcher.trailingN;
    drawUnits();
    R.write(it.phrase.units.map(u => u.s).join(''), tierColor(world.combo, R.time));
    world.phraseDone(!phraseMiss);
    if (!vs) Source.bookmark(stream, cursor + 1);
    if (it.end && world.state === 'run') { const k = world.loopDone(); if (k) banner(stream.looping ? `${world.stats.loops + 1}周目` : '打ち切り！', `物攻・魔攻 +${(5 * k).toFixed(k < 1 ? 1 : 0)}%`, 'loop'); }
    if (world.state !== 'run') return;
    setPhrase(cursor + 1);
  }

  // ---- 文章の帯 ----
  const stripNodes = new Map();
  function makePhrase(i) {
    const it = stream.at(i), n = el('span', 'ph');
    if (it.first && i > 0) n.classList.add('first');
    n.units = it.phrase.units.map(u => {
      const s = el('span', 'u' + (u.r ? '' : ' skip')), b = el('span', 'b', u.s === ' ' ? '\u00a0' : u.s);
      if (u.kanji && u.r) { const r = el('ruby'); r.append(b, el('rt', '', u.r)); s.append(r); } else s.append(b);
      n.append(s);
      return { el: s, from: u.from, to: u.to, p: 0 };
    });
    return n;
  }
  function layoutStrip(instant) {
    const strip = $('#strip');
    let shift = 0;
    for (const [i, n] of stripNodes) if (i < cursor - 3 || i > cursor + 7) { if (i < cursor) shift += n.offsetWidth; n.remove(); stripNodes.delete(i); }
    for (let i = Math.max(0, cursor - 3); i <= cursor + 7; i++) if (!stripNodes.has(i)) { const n = makePhrase(i); stripNodes.set(i, n); strip.append(n); }
    if (shift) { strip.style.transition = 'none'; strip.style.transform = `translateX(${stripX + shift}px)`; void strip.offsetWidth; }
    for (const [i, n] of stripNodes) { n.classList.toggle('now', i === cursor); n.classList.toggle('past', i < cursor); }
    const cur = stripNodes.get(cursor);
    stripX = -(cur.offsetLeft + cur.offsetWidth / 2);
    strip.style.transition = instant ? 'none' : '';
    strip.style.transform = `translateX(${stripX}px)`;
  }
  let stripX = 0;
  function drawUnits() {
    const n = stripNodes.get(cursor), p = matcher.progress;
    for (const u of n.units) {
      const v = u.to === u.from ? (p >= u.from && p > 0 ? 1 : 0) : Math.max(0, Math.min(1, (p - u.from) / (u.to - u.from)));
      if (v === u.p) continue;
      u.p = v;
      u.el.style.setProperty('--p', v);
      u.el.classList.toggle('done', v >= 1);
    }
  }
  function drawKeys() {
    const [a, b, c] = $('#keys').children, rest = matcher.rest;
    a.textContent = matcher.typed.replace(/ /g, '␣');
    b.textContent = rest[0] === ' ' ? '␣' : rest[0] || '';
    c.textContent = rest.slice(1).replace(/ /g, '␣');
    // 次のキーが常に中央に来るようにして、視線を動かさずに済ませる
    $('#panel').classList.toggle('ascii', stream.at(cursor).ascii);
  }

  // ---- キー入力 ----
  let locked = 0;
  const lockInput = ms => { locked = performance.now() + ms; };
  const isLocked = () => performance.now() < locked;
  const CODE = { Minus: '-', Comma: ',', Period: '.', Slash: '/', Space: ' ' };
  // レベルアップと宝箱は勝手に開かず、スペースで開く。英文は空白もスペースで打つので「続けて2回」で区別する
  let spaces = 0;
  const spaceNeed = () => { const it = stream.at(cursor); return it.ascii || it.phrase.r.includes(' ') ? 2 : 1; };
  function onSpace() { // true なら、文章の打鍵としては扱わない（ミスにもしない）
    spaces++;
    if (matcher.nextKey === ' ') return false;
    const need = spaceNeed(), waiting = world.pendingLevels + world.pendingChests > 0 || !!kept.solo;
    if (waiting && spaces >= need) { spaces = 0; openPending(); }
    return waiting || need === 1;
  }
  let imeWarned = false;
  function keyOf(e) {
    if (e.key === 'Process' || e.key === 'Unidentified' || e.isComposing || e.keyCode === 229) {
      if (!imeWarned) { imeWarned = true; toast('日本語入力（IME）をオフにすると正確に打てます', 5000); }
      const m = e.code.match(/^(?:Key([A-Z])|Digit(\d))$/);
      return m ? (m[1] ? (e.shiftKey ? m[1] : m[1].toLowerCase()) : m[2]) : CODE[e.code] || null;
    }
    return e.key.length === 1 ? e.key : null;
  }
  addEventListener('keydown', e => {
    if (screen === 'dex') { if (e.key === 'Escape') { e.preventDefault(); closeDex(); } return; }
    if (screen === 'versus' || screen === 'standing') return;
    if (screen === 'title') {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); begin(); }
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Tab' && screen === 'play') { e.preventDefault(); return; }
    if (screen === 'play') {
      if (e.key === 'Escape') { e.preventDefault(); if (!e.repeat) { if (vs) Dopa.Party.openMenu(); else pause(); } return; }
      if (e.key === 'Enter') { e.preventDefault(); if (!e.repeat) world.burst(); return; }
      const ch = keyOf(e);
      if (ch === null) return;
      e.preventDefault();
      if (e.repeat) return;
      if (ch !== ' ') spaces = 0; else if (onSpace()) return;
      type(ch);
      return;
    }
    if (e.repeat) return;
    const onButton = e.target.closest?.('button') && (e.key === 'Enter' || e.key === ' ');
    const key = e.key === 'Process' ? e.code.replace(/^(Digit|Numpad|Key)/, '') : e.key, digit = /^\d$/.test(key) ? (+key + 9) % 10 : -1; // 1〜9, 0 → 0〜9
    if (screen === 'menu') { if (key === 'Escape') { e.preventDefault(); backToPlay(); } return; }
    if (vs && key === 'Escape' && /^(level|chest|keep)$/.test(screen)) { e.preventDefault(); putBack(); return; }
    if (screen === 'level' || (screen === 'chest' && !spinning())) {
      if (key === 'ArrowRight' || key === 'ArrowLeft') { e.preventDefault(); focusCard(key === 'ArrowRight' ? 1 : -1); return; }
      if (isLocked()) { e.preventDefault(); return; }
      if (digit >= 0) { e.preventDefault(); $$(`#${screen} .card`)[digit]?.click(); } else if (screen === 'level' && /^r$/i.test(key)) reroll();
      return;
    }
    if (isLocked()) { e.preventDefault(); return; }
    if (screen === 'chest') { if (key === 'Enter' || key === ' ' || digit >= 0) { e.preventDefault(); stopAll(); } return; }
    if (screen === 'keep') {
      if (digit >= 0) { e.preventDefault(); $$('#keep .mat')[digit]?.click(); }
      if (key === 'Enter' && keep !== null) { e.preventDefault(); doKeep(); }
      return;
    }
    if (screen === 'pause') { if (e.key === 'Escape') resume(); return; }
    if (screen === 'result') { if (e.key === 'Enter' && !onButton) { e.preventDefault(); startGame(); } if (e.key === 'Escape') toTitle(); }
  });

  function pause() { if (screen !== 'play') return; show('pause'); Audio.duck(9999); $('#build').replaceChildren(Items.holdings(world, { detail: true })); $('#resume').focus(); }
  function resume() { backToPlay(0.5); }
  function backToPlay(ramp = 0.8) {
    document.activeElement?.blur();
    show('play'); if (!vs) { rampT = ramp; timeScale = 0.12; } Audio.unduck();
    drawSlots();
    for (const c of gained) document.querySelector(`#hud-l [data-id="${c.id}"]`)?.closest('.cap').classList.add('got');
    if (gained.length === 1) { const d = Items.describe(gained[0], world); R.text(0, -62, `${d.name}${d.lv ? ` Lv${d.lv}` : ''}`, d.color, 28, 1.6, 4); }
    gained = [];
    notice = vs?.takeSign() || notice;
    if (notice) { banner(...notice); notice = null; }
  }
  addEventListener('blur', () => { if (!vs && !D.awake && screen === 'play' && started) pause(); });
  document.addEventListener('visibilitychange', () => { if (!vs && document.hidden && screen === 'play' && started) pause(); });
  $('#resume').onclick = resume;
  $('#restart').onclick = $('#again-top').onclick = () => startGame(null, null, true);
  $('#quit').onclick = $('#back').onclick = toTitle;
  $('#again').onclick = () => startGame();
  $('#endless').onclick = () => { world.continueEndless(); Audio.unduck(); banner('エンドレス', 'どこまでも打て'); setPhrase(cursor + 1); backToPlay(); };

  // ---- 図鑑 ----
  let dexFrom = 'title';
  function openDex() { dexFrom = screen; Items.drawDex(); show('dex'); $('#dex-close').focus(); }
  function closeDex() { show(dexFrom); drawDexCount(); }
  function drawDexCount() { $$('[data-dex]').forEach(b => { b.querySelector('small').textContent = `${Items.found()} / ${Items.total}`; }); }
  $$('[data-dex]').forEach(b => { b.onclick = openDex; });
  $('#dex-close').onclick = closeDex;

  // ================= レベルアップと宝箱 =================
  function openPending() {
    if (screen !== 'play' || !/^(run|down)$/.test(world.state) || (vs && !started)) return false;
    if (kept.solo) { kept.solo = false; openKeep(); return true; }
    if (world.pendingChests > 0) { openChest(); return true; }
    if (world.pendingLevels > 0) { openLevel(); return true; }
    return false;
  }
  // 選び終わったら、残りがあれば続けて開き、なければゲームに戻る
  function nextPending() { show('play'); if (!openPending()) backToPlay(); }
  // 対戦では、選ばずに画面へ戻れる（Esc）。出ていたカードは取っておき、次に開いたときも同じものを出す
  function putBack() {
    if (leaving) return; // もう選んだあと
    if (screen === 'level') { kept.level = { offer, shown }; world.pendingLevels++; }
    if (screen === 'chest') { if (spinning()) stopAll(); kept.chest = chest; chest = null; world.pendingChests++; }
    if (screen === 'keep') { kept.solo = true; keep = null; }
    backToPlay();
  }
  let offer = [], shown = [], focused = 0, leaving = false; // shown は見せるカード。夢見がちのときだけ offer と違う
  // レベルアップと宝箱で共通：選択肢をカードにして並べる。枚数が増えたら幅を詰める
  function dealCards(sel, list, pick) {
    const n = list.length, box = $(`${sel} .cards`), room = innerWidth - D.inset, wd = Math.max(200, Math.min(innerWidth <= 900 ? 250 : 290, Math.floor((room - 64 - 14 * (n - 1)) / n)));
    Preview.clear();
    box.classList.toggle('many', n > 3); box.classList.toggle('oneline', n * wd + 14 * (n - 1) <= room - 48); box.style.setProperty('--cw', `${wd}px`);
    box.replaceChildren(...list.map((c, i) => {
      const b = Items.card(c, i, world, wd);
      b.onclick = () => { if (!isLocked()) pick(i); };
      b.onfocus = b.onmouseenter = () => drawHave(sel, c);
      b.onblur = b.onmouseleave = () => drawHave(sel, null);
      return b;
    }));
    $(`${sel} .nums`).replaceChildren(...list.map((c, i) => el('kbd', '', String(i + 1))), ' で選ぶ');
    drawHave(sel, null);
    focused = 0;
  }
  const freeze = sel => $$(`${sel} .card`).forEach(n => { n.onfocus = n.onblur = n.onmouseenter = n.onmouseleave = null; });
  function drawHave(sel, preview) { $(`${sel} .have`).replaceChildren(Items.holdings(world, { preview })); }
  function focusCard(d) { const cs = $$(`#${screen} .card`); if (document.activeElement?.classList.contains('card')) focused = (focused + d + cs.length) % cs.length; cs[focused].focus(); }

  function openLevel() {
    world.pendingLevels--;
    const old = kept.level; kept.level = null; leaving = false;
    offer = old?.offer || world.choices(); shown = old?.shown || (vs || D.curse)?.dream(offer) || offer;
    drawCards();
    show('level'); lockInput(450); Audio.duck(9999); Audio.sfx.ui();
  }
  function drawCards() {
    $('#level .sub').replaceChildren(`レベル ${world.level - world.pendingLevels}${world.pendingLevels ? `（あと${world.pendingLevels}回選べます）` : ''}`, Items.statline(world));
    if (shown !== offer) $('#level .sub').prepend(el('b', 'dreamy', '夢見がち：表示がうそかもしれない'));
    dealCards('#level', shown, choose);
    $('#reroll').replaceChildren(el('kbd', '', 'R'), ` 引き直す（残り${world.rerolls}）`);
    $('#reroll').disabled = !world.rerolls;
  }
  function reroll() { if (!world.rerolls || isLocked()) return; world.rerolls--; shown = offer = world.choices(); drawCards(); Audio.sfx.ui(); lockInput(200); }
  $('#reroll').onclick = reroll;
  function choose(i) {
    lockInput(300); leaving = true;
    $$('#level .card').forEach((n, k) => n.classList.add(k === i ? 'picked' : 'gone'));
    freeze('#level');
    Audio.sfx.select();
    world.apply(offer[i]);
    if (shown[i] !== offer[i]) toast(`じつは「${Items.describe(offer[i], world).name}」だった！`, 2600);
    drawHave('#level', null);
    $('#level .sub').lastChild.replaceWith(Items.statline(world));
    setTimeout(() => { if (screen === 'level') nextPending(); }, vs ? 240 : 380);
  }

  // ---- 宝箱：3枚が順に開き、1つ（大当たりなら2つ）選ぶ ----
  let chest = null;
  const spinning = () => !!chest && chest.n < chest.offer.length;
  function openChest() {
    const old = kept.chest; kept.chest = null; leaving = false;
    if (old) world.pendingChests--;
    chest = old || { ...world.openChest(), n: 0, timer: 0, got: [] };
    const faces = Object.values(SPECIALS).map(x => x.icon);
    $('#chest').className = 'screen over';
    $('#chest h2').textContent = '宝箱!'; $('#chest .sub').textContent = '何が出るかな';
    dealCards('#chest', chest.offer, takeSpecial);
    if (old) { $$('#chest .card').forEach((b, i) => b.classList.toggle('picked', old.got.includes(old.offer[i].id))); chestReady(); show('chest'); lockInput(200); Audio.duck(9999); return; }
    $$('#chest .card').forEach(b => { b.classList.add('spin'); b.append(el('span', 'mask', Items.cap('sp', '#6d6680', '？'))); });
    show('chest'); lockInput(350); Audio.duck(9999);
    let tick = 0;
    const spin = () => {
      tick++;
      $$('#chest .mask .cap').forEach((c, i) => { c.textContent = faces[(tick * 7 + i * 5) % faces.length]; });
      Audio.sfx.reel(tick);
      if (tick >= 9 && (tick - 9) % 5 === 0) stopOne();
      if (spinning()) chest.timer = setTimeout(spin, 62);
    };
    spin();
  }
  function stopOne() {
    const b = $$('#chest .card')[chest.n++];
    b.classList.remove('spin'); b.classList.add('hit');
    b.querySelector('.mask').remove();
    if (spinning()) { Audio.sfx.select(); return; }
    Audio.sfx.jackpot(chest.picks > 1 ? 5 : 1);
    chestReady();
  }
  function chestReady() {
    const big = chest.picks > 1;
    $('#chest').classList.add('open'); $('#chest').classList.toggle('big', big);
    $('#chest h2').textContent = big ? '大当たり!' : '特別強化!';
    $('#chest .sub').textContent = `${chest.picks}つ選べます。攻撃・ステータスの枠は使いません`;
  }
  function stopAll() { clearTimeout(chest.timer); while (spinning()) stopOne(); lockInput(250); }
  function takeSpecial(i) {
    if (!chest) return;
    if (spinning()) { stopAll(); return; }
    const cards = $$('#chest .card'), c = chest.offer[i];
    if (cards[i].classList.contains('picked')) return;
    cards[i].classList.add('picked');
    Audio.sfx.select();
    world.apply(c);
    chest.got.push(c.id);
    drawHave('#chest', null);
    if (--chest.picks > 0) { lockInput(200); $('#chest .sub').textContent = 'もう1つ選べます'; return; }
    lockInput(400); leaving = true;
    freeze('#chest');
    cards.forEach(n => { if (!n.classList.contains('picked')) n.classList.add('gone'); });
    const solo = chest.got.includes('solo');
    chest = null;
    setTimeout(() => { if (screen === 'chest') { if (solo) openKeep(); else nextPending(); } }, 420);
  }
  // ---- 一本槍：残す攻撃アイテムを1つ選ぶ ----
  // いま合体できる組も、合体させてまとめて残せる
  let keep = null;
  function openKeep() { keep = null; leaving = false; kept.level = null; drawKeep(); show('keep'); lockInput(250); Audio.duck(9999); }
  const keepSets = () => [...world.unionable().map(c => ({ union: c.id, ids: UNIONS[c.id].of, name: UNIONS[c.id].name, icon: Items.pairCap(UNIONS[c.id].of) })), ...Items.groups(world, world.weapons).map(ids => ({ ids, name: Items.groupName(world, ids), icon: Items.groupCap(world, ids) }))];
  const soloLv = ids => { const g = world.soloGain(ids); return ids.map(id => world.weapons[id] + g).join('＋'); };
  function drawKeep() {
    const sets = keepSets(), on = keep === null ? null : sets[keep];
    $('#keep .mats').replaceChildren(el('div', '', Items.kindTag('atk'), el('div', '', ...sets.map((x, i) => {
      const b = el('button', 'mat' + (keep === i ? ' on' : ''), el('kbd', '', String((i + 1) % 10)), x.icon, el('span', '', x.name, el('small', '', `${x.union ? '合体して ' : ''}Lv${x.ids.map(id => world.weapons[id]).join('＋')} → Lv${soloLv(x.ids)}`)));
      b.type = 'button'; b.onclick = () => { if (!isLocked()) { keep = i; Audio.sfx.ui(); drawKeep(); } };
      return b;
    }))));
    $('#keep .made').className = 'made' + (on ? ' ready' : '');
    const drop = on && Object.keys(world.weapons).filter(id => !on.ids.includes(id));
    $('#keep .made').replaceChildren(...(on
      ? [on.icon.cloneNode(true), el('span', '', `${on.name}　Lv${soloLv(on.ids)}`, el('small', '', `手放す：${drop.map(id => Items.ownedName(world, id)).join('、') || 'なし'}${drop.includes('shot') ? '（打鍵弾はLv1に戻って撃ち続けます）' : ''}`))]
      : [el('span', '', '数字キーかクリックで、残すものを選んでください')]));
    $('#keep-ok').disabled = !on;
  }
  function doKeep() {
    const on = keep !== null && keepSets()[keep];
    if (isLocked() || !on) return;
    if (on.union) world.apply({ type: 'union', id: on.union, lv: 1 });
    world.goSolo(on.ids);
    keep = null; lockInput(900); leaving = true; Audio.sfx.evolve();
    $('#keep .made').classList.add('done'); $('#keep-ok').disabled = true;
    setTimeout(() => { if (screen === 'keep') nextPending(); }, 850);
  }
  $('#keep-ok').onclick = doKeep;

  // ================= ゲーム内の出来事 =================
  let praiseT = 0;
  function onEvent(type, a, b, c, d) {
    R.on(type, world, a, b, c, d);
    vs?.on(type, a, b, c);
    const S = Audio.sfx;
    switch (type) {
      case 'miss': S.miss(); break;
      case 'guard': S.guard(); break;
      case 'kill':
        S.kill(b);
        if (b >= 10 && R.time > praiseT && !announcing()) { praiseT = R.time + 2.5; R.text(0, -112, b >= 25 ? `${b}体撃破!!` : b >= 16 ? '一網打尽！' : 'ごっそり！', '#f4ff3a', b >= 25 ? 44 : 32, 1.1); }
        break;
      case 'gem': S.gem(a); break;
      case 'phrase': S.phrase(a); if (a) pulse($('#panel'), 'perfect'); break;
      case 'nova': S.nova(); break;
      case 'bolt': S.bolt(); break;
      case 'laser': S.laser(); break;
      case 'boom': S.boom(); break;
      case 'hurt': S.hurt(); break;
      case 'heal': if (!b) S.heal(); break;
      case 'comboMark': S.combo(a); banner(`${a}コンボ`, a % 100 === 0 ? '指が止まらない' : '', 'combo'); break;
      case 'gaugeFull': S.gaugeFull(); break;
      case 'fever': S.fever(); banner('ドパ解放', '威力2倍', 'fever'); document.body.classList.add('fever'); break;
      case 'feverEnd': document.body.classList.remove('fever'); break;
      case 'boss': S.warn(); $('#boss').hidden = false; banner(a.name, 'ノーミスで文節を打つと盾が速く割れる', 'boss'); break;
      case 'shieldHit': S.shield(); break;
      case 'bossShield': S.warn(); banner('盾が復活した', '文節を打ち切れ', 'boss'); break;
      case 'bossBreak': S.breakShield(); break;
      case 'bossDown': S.bossDown(); slowT = 0.9; $('#boss').hidden = true; break;
      case 'wave': banner(WAVES[Math.min(a, WAVES.length - 1)].name, `${world.endless ? `エンドレス ${a - WAVES.length + 1}` : `第${a + 1}波`}「${world.feel.name}」　敵が一段強くなった`); break;
      case 'tide':
        if (a === 'rush') { S.rush(); R.text(0, -150, 'ラッシュ！', '#ff5d3a', 46, 1.5); }
        if (a === 'calm') R.text(0, -150, 'ひと息', '#e9f4ff', 28, 1.4);
        break;
      case 'goldSpawn': R.text(0, -120, '金の文字が出た！', '#ffd84a', 26, 1.6); break;
      case 'gold': S.gold(); break;
      case 'loop': S.loop(a); break;
      case 'evolve': S.evolve(); break;
      case 'raise': S.raise(); break;
      case 'solo': notice = ['一本槍！', `${a.map(id => `${Items.ownedName(world, id)} Lv${world.weapons[id]}`).join('＋')}　まだまだ伸びる`, 'loop']; a.forEach(id => Items.record({ type: 'weapon', id, lv: world.weapons[id] })); break;
      case 'union': S.evolve(); notice = [UNIONS[a].name, UNIONS[a].desc, 'loop']; break;
      case 'revive': S.loop(1); slowT = 0.6; banner('再版決定！', a ? `復活した　あと${a}回` : '復活した　敵を押し返した', 'loop'); drawSlots(); break;
      case 'snipe': S.snipe(); break;
      case 'counter': S.nova(); break;
      case 'gain': { gained.push(a); const name = Items.record(a); if (name) { fresh.push(name); drawDexCount(); } break; }
      case 'rank': if (!notice || notice[2] === 'rank') notice = [`${LINES[a].name} ランク${RANK_NAME[b]}`, LINES[a].ranks[b - 1], 'rank']; document.documentElement.style.setProperty('--rank', LINES[a].color); break;
      case 'down': S.dead(); $('#boss').hidden = true; document.body.classList.remove('fever'); $('#banner').className = ''; break;
      case 'back': S.level(); banner('復活！', '3秒間は、攻撃を受けない', 'back'); break;
      case 'bossGone': $('#boss').hidden = true; break;
      case 'thaw': S.thaw(); break;
      case 'dead': S.dead(); $('#boss').hidden = true; document.body.classList.remove('fever'); setTimeout(() => { if (world?.state === 'dead') finish(false); }, 900); break;
      case 'clear': S.clear(); document.body.classList.remove('fever'); setTimeout(() => { if (world?.state === 'clear') finish(true); }, 1900); break;
    }
  }

  // ================= HUD =================
  function drawSlots() {
    const row = (kind, label, owned, slots) => {
      const sets = Items.groups(world, owned), lv = id => (world.evolved[id] ? '極' : '') + (world.evolved[id] && !world.solo ? '' : owned[id]);
      return el('div', 'srow' + (slots > SLOTS ? ' tight' : ''), el('span', '', label), ...sets.map(ids => Items.groupCap(world, ids, el('i', '', ids.map(lv).join('・')))), ...Array.from({ length: slots - sets.length }, () => Items.cap(kind + ' none', '#59526a', '')));
    };
    $('#hud-sp').replaceChildren(...(Items.specials(world) || []), ...Items.extras(world));
    const more = world.slots('sts') > SLOTS; // 枠が増えたら、見出しを短くして1行に収める
    $('#slots').classList.toggle('more', more);
    $('#slots').replaceChildren(row('atk', '攻撃', world.weapons, world.slots('atk')), row('sts', more ? 'ステ' : 'ステータス', world.passives, world.slots('sts')));
    $('#hud-lines').replaceChildren(...Object.keys(LINES).filter(k => world.points[k]).sort((a, b) => world.points[b] - world.points[a]).map(k => {
      const pt = world.points[k], r = world.ranks[k], from = r ? RANK_AT[r - 1] : 0, to = RANK_AT[r];
      const bar = el('i'), n = el('div', '', Items.lineTag(k), el('b', '', RANK_NAME[r] || '−'), el('span', 'bar', bar), el('span', 'pt', to ? `${pt}/${to}` : '最大'));
      bar.style.width = `${to ? ((pt - from) / (to - from)) * 100 : 100}%`;
      n.style.setProperty('--c', LINES[k].color);
      return n;
    }));
    const m = world.main && LINES[world.main];
    $('#flow').hidden = !m?.meter;
    if (m?.meter) { $('#flow').style.setProperty('--c', m.color); $('#flow span').textContent = m.meter; }
  }
  const cache = {};
  const put = (sel, v) => { if (cache[sel] !== v) { cache[sel] = v; $(sel).textContent = v; } };
  const width = (sel, v) => { const s = `${Math.round(v * 1000) / 10}%`; if (cache['w' + sel] !== s) { cache['w' + sel] = s; $(sel).style.width = s; } };
  const HUD_STATS = ['ad', 'ap', 'spd', 'acc'];
  let statT = 0;
  $('#hud-stats').replaceChildren(...HUD_STATS.map(k => { const b = el('b', '', '0'), n = el('span', '', STATS[k].name, b); b.id = `stat-${k}`; n.style.setProperty('--c', STATS[k].color); return n; }));
  let comboShown = -1, waitShown = 0, levelShown = 0;
  // 強化を選べることを、打っている文章のすぐ下で知らせる
  function drawReady() {
    const lv = world.pendingLevels, ch = world.pendingChests + (kept.solo ? 1 : 0), n = lv + ch, box = $('#ready');
    if (n !== waitShown) {
      box.hidden = !n;
      if (n > waitShown) { pulse(box, 'pop'); Audio.sfx.level(); if (lv > levelShown) R.text(0, -62, 'レベルアップ！', '#9cc8ff', 28, 1.4, 4); }
      waitShown = n; levelShown = lv;
    }
    if (!n) return;
    put('#ready span', `${spaceNeed() > 1 ? 'を2回押して' : 'を押して'}${!lv ? '宝箱を開ける' : ch ? '宝箱とレベルアップ' : 'レベルアップ'}`);
    put('#ready b', (n > 1 ? `×${n}` : '') + (vs && world.state === 'run' ? `　${world.held.toFixed(1)}秒止まる` : ''));
  }
  function drawHud() {
    const w = world, s = w.stats, color = tierColor(w.combo, R.time);
    document.documentElement.style.setProperty('--hl', color);
    width('#xp i', Math.min(1, w.xp / w.xpNeed)); put('#lv', `Lv ${w.level}`);
    width('#hp i', w.hp / w.maxHp); put('#hp b', `${Math.ceil(w.hp)} / ${w.maxHp}`);
    $('#hp').classList.toggle('low', w.hp / w.maxHp < 0.3);
    put('#guards', w.s.guard ? 'ミス帳消し ' + '●'.repeat(w.guard) + '○'.repeat(Math.max(0, w.s.guard - w.guard)) : '');
    put('#clock', mmss(vs ? Math.ceil(vs.left) : w.t));
    if (cache.last !== (vs && vs.left <= 30)) { cache.last = vs && vs.left <= 30; $('#clock').classList.toggle('last', !!cache.last); }
    put('#wave', w.boss ? (w.boss.life > 70 ? 'ボスが突撃中！' : 'ボス戦') : `${WAVES[Math.min(w.wave, WAVES.length - 1)].name}「${w.feel.name}」　ボスまで ${Math.ceil(w.bossIn)}秒`);
    if (cache.tide !== w.tide[1]) { cache.tide = w.tide[1]; $('#clock').classList.toggle('rush', w.tide[1] === 'rush'); }
    if (w.boss) {
      put('#boss-name', w.boss.name); width('#boss-bar i', Math.max(0, w.boss.hp / w.boss.max));
      put('#boss-tip', w.boss.shield > 0 ? `盾 残り${w.boss.shield}枚：文節を打ち切って割れ` : w.boss.stun > 0 ? '今がチャンス！ ダメージ1.5倍' : '');
      put('#boss-def', `物防${w.boss.ar}　魔防${w.boss.mr}`);
    }
    put('#h-score', fmt(s.score)); put('#h-kills', fmt(s.kills)); 
    put('#h-acc', (s.keys + s.misses ? (s.keys / (s.keys + s.misses)) * 100 : 100).toFixed(0) + '%');
    if (w.main && LINES[w.main].meter) width('#flow i', w.meter);
    if (R.time > statT || R.time < statT - 1) { statT = R.time + 0.2; const st = w.st; for (const k of HUD_STATS) put(`#stat-${k}`, String(Math.round(st[k]))); } // 打/分は揺れるので、0.2秒ごとに書きかえる
    if (cache.awake !== w.awake) { cache.awake = w.awake; $('#combo').classList.toggle('awake', w.awake); }
    put('#h-loop', stream.looping ? `${s.loops + 1}周目` : `${s.loops + 1}本目`);
    if (comboShown !== w.combo) {
      const up = w.combo > comboShown;
      comboShown = w.combo;
      put('#combo b', String(w.combo)); put('#combo em', `威力 ×${w.comboMult.toFixed(1)}`);
      $('#combo').style.setProperty('--z', 1 + tierIndex(w.combo) * 0.09);
      if (up) pulse($('#combo b'), 'bump'); else pulse($('#combo'), 'drop');
    }
    drawReady();
    const ready = w.burstReady;
    width('#gauge i', w.fever > 0 ? Math.min(1, w.fever / w.s.feverLen) : w.gaugeRatio);
    $('#gauge').classList.toggle('ready', ready);
    put('#gauge span', w.fever > 0 ? `フィーバー ${Math.ceil(w.fever)}` : ready ? 'Enter でドパ解放！' : 'ドパゲージ');
  }

  // ================= メインループ =================
  const STEP = 1 / 60;
  let acc = 0, prev = performance.now();
  function frame(now) {
    const real = Math.min(0.05, (now - prev) / 1000), game = real * D.rate;
    prev = now;
    Preview.tick(real);
    if (vs && world) vs.tick(game);
    if ((screen === 'play' || live()) && world) {
      if (started) {
        if (vs) { rampT = slowT = 0; timeScale = 1; } // 対戦では、全員の時間を同じ速さで進める
        if (rampT > 0) { rampT -= real; timeScale = Math.min(1, timeScale + real * 1.4); if (rampT <= 0) timeScale = 1; }
        let sp = timeScale;
        if (slowT > 0) { slowT -= real; sp *= 0.25; }
        acc += game * sp + STEP * D.nudge; D.nudge = 0;
        while (acc >= STEP) { acc -= STEP; world.step(STEP); }
        Audio.mood(Math.min(1, 0.15 + world.combo / 160 + (world.boss ? 0.25 : 0)), world.fever > 0);
      }
      if (world) { R.draw(world, Math.min(0.05, game), { key: matcher.nextKey }); (vs || D.curse)?.paint(); drawHud(); }
    } else if (world && !/^(title|versus)$/.test(screen)) {
      R.draw(world, /^(result|standing)$/.test(screen) ? real * 0.3 : 0, { key: matcher.nextKey });
    } else R.draw(null, real, {});
    requestAnimationFrame(frame);
  }
  addEventListener('resize', () => { R.resize(); if (world) layoutStrip(true); });

  drawRecord(); drawDexCount();
  show('title');
  Source.init();
  requestAnimationFrame(frame);

  // 対戦（party.js）から使う入口
  Dopa.Game = {
    get world() { return world; }, get screen() { return screen; }, R, show, banner, announcing, back: backToPlay, redraw: drawSlots, quit: toTitle,
    play(st, party) { startGame(st, party); },
    go() { started = true; },
    stop() { started = false; document.body.classList.remove('fever'); $('#boss').hidden = true; Audio.duck(9999); Audio.mood(0.2, false); },
    lobby() { toTitle(); show('versus'); },
    // 画面が裏にあるあいだ、描かずに時間だけ進める
    advance(dt) { if (!started || !world) return; for (let t = 0; t < dt; t += STEP) world.step(STEP); },
  };
  Object.assign(D, { type, openPending, begin, seek: i => setPhrase(i, true) });
})();
