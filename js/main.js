// 画面の切り替え・打鍵・HUD。World（ルール）と Renderer（絵）と Audio（音）をつなぐ。
(() => {
  'use strict';
  const { Romaji, World, Renderer, Audio, Source, Items, Preview, WEAPONS, PASSIVES, LINES, RANK_AT, RANK_NAME, DIFFICULTY, WAVES, RANKS, WEAPON_SLOTS, PASSIVE_SLOTS, tierColor, tierIndex } = Dopa;
  const { $, $$, el, fmt, mmss, store, save, toast, pulse } = Dopa.UI;

  const R = new Renderer($('#cv'));
  let screen = 'title', world = null, stream = null, matcher = null;
  let cursor = 0, phraseMiss = false, phraseKeys = 0, started = false;
  let timeScale = 1, rampT = 0, slowT = 0, missMap = {}, rerolls = 0, swallowN = false;
  let notice = null, gained = [], fresh = []; // 画面に戻ったら知らせること

  function show(name) { if (!/^(level|dex)$/.test(name)) Preview.clear(); screen = name; document.body.dataset.screen = name; }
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

  $('#start').onclick = begin;
  let starting = false;
  async function begin() {
    if (starting) return;
    starting = true;
    Audio.init();
    $('#start').classList.add('busy');
    try {
      const st = await Source.prepare();
      if (st) startGame(st);
    } finally { starting = false; $('#start').classList.remove('busy'); }
  }

  // ================= ゲームの開始と終了 =================
  function startGame(st = null) {
    document.activeElement?.blur(); // 入力欄から離れると IME が効かなくなり、そのまま打てる
    if (st) stream = st; else if (!stream.looping) stream = new Source.Stream(null, stream.opts); // もう一度：ランダムなら別の文章で
    world = new World({ difficulty: store.difficulty, practice: store.opts.practice, emit: onEvent });
    R.reset(); R.resize();
    cursor = 0; started = false; missMap = {}; rerolls = 3; timeScale = 1; rampT = 0; slowT = 0; acc = 0;
    notice = null; gained = []; fresh = [];
    onEvent('gain', { type: 'weapon', id: 'shot', lv: 1, line: null }); gained = [];
    $('#strip').replaceChildren(); stripNodes.clear();
    $('#boss').hidden = true; document.body.classList.remove('fever');
    show('play'); // 幅を測るので、表示してから並べる
    setPhrase(0, true);
    drawSlots();
    Audio.startBgm(); Audio.mood(0, false); Audio.unduck();
    banner('打てばはじまる', stream.at(0).ascii ? 'IMEはオフで' : 'ローマ字入力・IMEはオフで', 'hold');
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
    Audio.duck(9999); Audio.mood(0.2, false);
    show('result'); lockInput(700);
  }
  function toTitle() { world = null; document.body.classList.remove('fever'); Audio.stopBgm(); R.reset(); show('title'); drawRecord(); $('#banner').className = ''; }

  // ================= 打鍵 =================
  const nextKeysOf = i => Romaji.firstKeys(stream.at(i).phrase.r);
  function setPhrase(i, instant) {
    cursor = i; phraseMiss = false; phraseKeys = 0;
    const it = stream.at(i);
    matcher = new Romaji.Matcher(it.phrase.r, { caseSensitive: store.opts.caseSensitive, nextFirst: nextKeysOf(i + 1) });
    layoutStrip(instant); drawKeys();
    $('#docbar i').style.width = `${it.at * 100}%`;
    if (stream.files > 1) {
      put('#docname', `${it.name}　${it.file + 1} / ${stream.files}`);
      if (it.first && i) pulse($('#docname'), 'bump');
    } else put('#docname', '');
  }
  function type(ch) {
    if (world.state !== 'run') return;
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
    if (it.end && world.state === 'run') { const k = world.loopDone(); if (k) banner(stream.looping ? `${world.stats.loops + 1}周目` : '打ち切り！', `攻撃力 +${(5 * k).toFixed(k < 1 ? 1 : 0)}%`, 'loop'); }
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
    const need = spaceNeed(), waiting = world.pendingLevels + world.pendingChests > 0;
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
    if (screen === 'title') {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); begin(); }
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Tab' && screen === 'play') { e.preventDefault(); return; }
    if (screen === 'play') {
      if (e.key === 'Escape') { e.preventDefault(); if (!e.repeat) pause(); return; }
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
    if (screen === 'level') {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); focusCard(e.key === 'ArrowRight' ? 1 : -1); return; }
      if (isLocked()) { e.preventDefault(); return; }
      const n = '123'.indexOf(e.key === 'Process' ? e.code.replace(/^(Digit|Numpad)/, '') : e.key);
      if (n >= 0 && n < offer.length) { e.preventDefault(); choose(n); } else if (e.key === 'r' || e.key === 'R') reroll();
      return;
    }
    if (isLocked()) { e.preventDefault(); return; }
    if (screen === 'chest') { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); chestNext(); } return; }
    if (screen === 'pause') { if (e.key === 'Escape') resume(); return; }
    if (screen === 'result') { if (e.key === 'Enter' && !onButton) { e.preventDefault(); startGame(); } if (e.key === 'Escape') toTitle(); }
  });

  function pause() { if (screen !== 'play') return; show('pause'); Audio.duck(9999); $('#build').replaceChildren(Items.holdings(world, { detail: true })); $('#resume').focus(); }
  function resume() { backToPlay(0.5); }
  function backToPlay(ramp = 0.8) {
    document.activeElement?.blur();
    show('play'); rampT = ramp; timeScale = 0.12; Audio.unduck();
    drawSlots();
    for (const c of gained) document.querySelector(`#slots [data-id="${c.id}"]`)?.classList.add('got');
    if (gained.length === 1) { const d = Items.describe(gained[0]); R.text(0, -62, `${d.name}${d.lv ? ` Lv${d.lv}` : ''}`, d.color, 28, 1.6, 4); }
    gained = [];
    if (notice) { banner(...notice); notice = null; }
  }
  addEventListener('blur', () => { if (screen === 'play' && started) pause(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && screen === 'play' && started) pause(); });
  $('#resume').onclick = resume;
  $('#restart').onclick = () => startGame();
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
    if (screen !== 'play' || world.state !== 'run') return false;
    if (world.pendingChests > 0) { openChest(); return true; }
    if (world.pendingLevels > 0) { openLevel(); return true; }
    return false;
  }
  let offer = [], focused = 0;
  function openLevel() {
    world.pendingLevels--;
    offer = world.choices(3);
    drawCards();
    show('level'); lockInput(450); Audio.duck(9999); Audio.sfx.ui();
  }
  function drawCards() {
    Preview.clear();
    $('#level .sub').textContent = `レベル ${world.level - world.pendingLevels}` + (world.pendingLevels ? ` ・ あと${world.pendingLevels}回選べます` : '');
    $('#level .cards').replaceChildren(...offer.map((c, i) => {
      const b = Items.card(c, i, world);
      b.onclick = () => { if (!isLocked()) choose(i); };
      b.onfocus = b.onmouseenter = () => drawHave('#level', c);
      b.onblur = b.onmouseleave = () => drawHave('#level', null);
      return b;
    }));
    drawHave('#level', null);
    focused = 0;
    $('#reroll').replaceChildren(el('kbd', '', 'R'), document.createTextNode(` 引き直す（残り${rerolls}）`));
    $('#reroll').disabled = !rerolls;
  }
  function drawHave(sel, preview) { $(`${sel} .have`).replaceChildren(Items.holdings(world, { preview })); }
  function focusCard(d) { const cs = $$('#level .card'); if (document.activeElement?.classList.contains('card')) focused = (focused + d + cs.length) % cs.length; cs[focused].focus(); }
  function reroll() { if (!rerolls || isLocked()) return; rerolls--; offer = world.choices(3); drawCards(); Audio.sfx.ui(); lockInput(200); }
  $('#reroll').onclick = reroll;
  function choose(i) {
    const c = offer[i];
    lockInput(300);
    $$('#level .card').forEach((n, k) => n.classList.add(k === i ? 'picked' : 'gone'));
    Audio.sfx.select();
    world.apply(c);
    drawHave('#level', null);
    $$('#level .card').forEach(n => { n.onfocus = n.onblur = n.onmouseenter = n.onmouseleave = null; });
    setTimeout(() => { if (screen === 'level') { show('play'); if (!openPending()) backToPlay(); } }, 380);
  }

  let chest = null;
  function openChest() {
    const got = world.openChest(), reels = $('#chest .reels');
    const faces = [...Object.values(WEAPONS), ...Object.values(PASSIVES)].map(x => x.icon);
    $('#chest h2').textContent = '宝箱!';
    $('#chest').className = 'screen over';
    reels.replaceChildren(...got.map(c => {
      return el('div', 'reel spin' + (c.type === 'evolve' ? ' evolve' : ''), el('span', 'kind', ''), Items.cap('atk', '#6d6680', '？'), el('b', 'name', ''), el('span', 'desc', ''));
    }));
    chest = { got, n: 0, timer: 0 };
    $('#chest .have').replaceChildren();
    show('chest'); lockInput(350); Audio.duck(9999);
    let tick = 0;
    const spin = () => {
      tick++;
      $$('.reel.spin .cap').forEach((c, i) => { c.textContent = faces[(tick * 7 + i * 5) % faces.length]; });
      Audio.sfx.reel(tick);
      if (tick >= 10 && (tick - 10) % 5 === 0) stopReel();
      if (chest && chest.n < got.length) chest.timer = setTimeout(spin, 62);
    };
    spin();
  }
  function stopReel() {
    const c = chest.got[chest.n], d = Items.describe(c), n = $$('#chest .reel')[chest.n], old = n.querySelector('.cap');
    chest.n++;
    n.classList.remove('spin'); n.classList.add('hit', d.kind); n.style.setProperty('--c', d.color);
    old.className = `cap ${d.kind}`; old.textContent = d.icon; old.style.setProperty('--c', d.color);
    n.querySelector('.kind').replaceChildren(...(d.kind === 'aid' ? ['補給'] : [el('span', `kindtag ${d.kind}`, d.kind === 'atk' ? '攻撃アイテム' : 'ステータスアイテム'), Items.lineTag(d.line)]));
    n.querySelector('.name').textContent = d.evolve ? `進化！ ${d.name}` : d.name + (d.lv ? ` Lv${d.lv}` : '');
    n.querySelector('.desc').replaceChildren(...(d.rows.length ? d.rows.map(([k, a, z]) => el('span', '', `${k} ${a ? a + ' → ' : ''}${z}`)) : [d.desc]));
    if (chest.n >= chest.got.length) {
      const size = chest.got.length;
      Audio.sfx.jackpot(size);
      $('#chest h2').textContent = size >= 5 ? '超大当たり!!' : size >= 3 ? '大当たり!' : '獲得!';
      $('#chest').classList.add('open', 'n' + size);
      drawHave('#chest', null);
      for (const g of chest.got) document.querySelector(`#chest .have [data-id="${g.id}"]`)?.closest('.own > div').classList.add('hit');
    } else Audio.sfx.select();
  }
  function chestNext() {
    if (!chest) return;
    clearTimeout(chest.timer);
    if (chest.n < chest.got.length) { while (chest.n < chest.got.length) stopReel(); lockInput(350); return; }
    chest = null;
    show('play');
    if (!openPending()) backToPlay();
  }
  $('#chest-ok').onclick = () => { if (!isLocked()) chestNext(); };

  // ================= ゲーム内の出来事 =================
  let praiseT = 0;
  function onEvent(type, a, b, c, d) {
    R.on(type, world, a, b, c, d);
    const S = Audio.sfx;
    switch (type) {
      case 'miss': S.miss(); break;
      case 'guard': S.guard(); break;
      case 'kill':
        S.kill(b);
        if (b >= 10 && R.time > praiseT && !$('#banner').getAnimations().length) { praiseT = R.time + 2.5; R.text(0, -112, b >= 25 ? `${b}体撃破!!` : b >= 16 ? '一網打尽！' : 'ごっそり！', '#f4ff3a', b >= 25 ? 44 : 32, 1.1); }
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
      case 'fever': S.fever(); banner('ドパ解放', '攻撃力2倍', 'fever'); document.body.classList.add('fever'); break;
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
      case 'snipe': S.snipe(); break;
      case 'counter': S.nova(); break;
      case 'gain': { gained.push(a); const name = Items.record(a); if (name) { fresh.push(name); drawDexCount(); } break; }
      case 'rank': notice = [`${LINES[a].name} ランク${RANK_NAME[b]}`, LINES[a].ranks[b - 1], 'rank']; document.documentElement.style.setProperty('--rank', LINES[a].color); break;
      case 'dead': S.dead(); $('#boss').hidden = true; document.body.classList.remove('fever'); setTimeout(() => { if (world?.state === 'dead') finish(false); }, 900); break;
      case 'clear': S.clear(); document.body.classList.remove('fever'); setTimeout(() => { if (world?.state === 'clear') finish(true); }, 1900); break;
    }
  }

  // ================= HUD =================
  function drawSlots() {
    const row = (kind, label, owned, slots) => {
      const ids = Object.keys(owned);
      return el('div', 'srow', el('span', '', label), ...ids.map(id => Items.ownedCap(world, id, el('i', '', world.evolved[id] && kind === 'atk' ? '極' : String(owned[id])))), ...Array.from({ length: slots - ids.length }, () => Items.cap(kind + ' none', '#59526a', '')));
    };
    $('#slots').replaceChildren(row('atk', '攻撃', world.weapons, WEAPON_SLOTS), row('sts', 'ステータス', world.passives, PASSIVE_SLOTS));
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
  let comboShown = -1, waitShown = 0, levelShown = 0;
  // 強化を選べることを、打っている文章のすぐ下で知らせる
  function drawReady() {
    const lv = world.pendingLevels, ch = world.pendingChests, n = lv + ch, box = $('#ready');
    if (n !== waitShown) {
      box.hidden = !n;
      if (n > waitShown) { pulse(box, 'pop'); Audio.sfx.level(); if (lv > levelShown) R.text(0, -62, 'レベルアップ！', '#9cc8ff', 28, 1.4, 4); }
      waitShown = n; levelShown = lv;
    }
    if (!n) return;
    put('#ready span', `${spaceNeed() > 1 ? 'を2回押して' : 'を押して'}${!lv ? '宝箱を開ける' : ch ? '宝箱とレベルアップ' : 'レベルアップ'}`);
    put('#ready b', n > 1 ? `×${n}` : '');
  }
  function drawHud() {
    const w = world, s = w.stats, color = tierColor(w.combo, R.time);
    document.documentElement.style.setProperty('--hl', color);
    width('#xp i', Math.min(1, w.xp / w.xpNeed)); put('#lv', `Lv ${w.level}`);
    width('#hp i', w.hp / w.maxHp); put('#hp b', `${Math.ceil(w.hp)} / ${w.maxHp}`);
    $('#hp').classList.toggle('low', w.hp / w.maxHp < 0.3);
    put('#guards', w.s.guard ? 'ミス帳消し ' + '●'.repeat(w.guard) + '○'.repeat(Math.max(0, w.s.guard - w.guard)) : '');
    put('#clock', mmss(w.t));
    put('#wave', w.boss ? (w.boss.life > 70 ? 'ボスが突撃中！' : 'ボス戦') : `${WAVES[Math.min(w.wave, WAVES.length - 1)].name}「${w.feel.name}」　ボスまで ${Math.ceil(w.bossIn)}秒`);
    if (cache.tide !== w.tide[1]) { cache.tide = w.tide[1]; $('#clock').classList.toggle('rush', w.tide[1] === 'rush'); }
    if (w.boss) {
      put('#boss-name', w.boss.name); width('#boss-bar i', Math.max(0, w.boss.hp / w.boss.max));
      put('#boss-tip', w.boss.shield > 0 ? `盾 残り${w.boss.shield}枚：文節を打ち切って割れ` : w.boss.stun > 0 ? '今がチャンス！ ダメージ1.5倍' : '');
    }
    put('#h-score', fmt(s.score)); put('#h-kills', fmt(s.kills)); put('#h-kpm', String(Math.round(w.kpm)));
    put('#h-acc', (s.keys + s.misses ? (s.keys / (s.keys + s.misses)) * 100 : 100).toFixed(0) + '%');
    if (w.main === 'speed' || w.main === 'exact') width('#flow i', w.main === 'speed' ? w.tempo : w.focus);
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
    const real = Math.min(0.05, (now - prev) / 1000);
    prev = now;
    Preview.tick(real);
    if (screen === 'play' && world) {
      if (started) {
        if (rampT > 0) { rampT -= real; timeScale = Math.min(1, timeScale + real * 1.4); if (rampT <= 0) timeScale = 1; }
        let sp = timeScale;
        if (slowT > 0) { slowT -= real; sp *= 0.25; }
        acc += real * sp;
        while (acc >= STEP) { acc -= STEP; world.step(STEP); }
        Audio.mood(Math.min(1, 0.15 + world.combo / 160 + (world.boss ? 0.25 : 0)), world.fever > 0);
      }
      if (world) { R.draw(world, real, { key: matcher.nextKey }); drawHud(); }
    } else if (world && screen !== 'title') {
      R.draw(world, screen === 'result' ? real * 0.3 : 0, { key: matcher.nextKey });
    } else R.draw(null, real, {});
    requestAnimationFrame(frame);
  }
  addEventListener('resize', () => { R.resize(); if (world) layoutStrip(true); });

  drawRecord(); drawDexCount();
  show('title');
  Source.init();
  requestAnimationFrame(frame);

  // 動作確認用
  Dopa.debug = { get world() { return world; }, get matcher() { return matcher; }, get screen() { return screen; }, type, openPending };
})();
