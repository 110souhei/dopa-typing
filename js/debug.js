// デバッグモード。URL に ?debug を付けたとき（手元のファイルなら F2 でも）だけ読み込まれる、開発用のパネル。
(() => {
  'use strict';
  const Dopa = globalThis.Dopa;
  const { debug: D, Game, Party, Items, Snapshot, Audio, WEAPONS, PASSIVES, SPECIALS, UNIONS, MOODS, JAMS, LINES, ENEMIES, WAVES, HEAT, VS, MAX_LV, CORE_R, UI: { $, $$, el, fmt, mmss, store, toast } } = Dopa;
  document.head.append(Object.assign(el('link'), { rel: 'stylesheet', href: 'css/debug.css' }));

  const WIDTH = 388; // パネルの幅。css/debug.css と同じ
  const KEY = 'dopa-typing-debug-panel', RESUME = 'dopa-typing-debug-resume';
  const read = (box, key) => { try { return JSON.parse(box.getItem(key)); } catch { return null; } };
  const write = (box, key, v) => { try { box.setItem(key, JSON.stringify(v)); } catch { /* 保存できなくても使える */ } };
  // パネルの設定。読み直しても残る
  const P = { open: true, tab: 'flow', auto: false, kpm: 200, miss: 3, pick: true, god: false, hit: false, awake: true, resume: true, still: false, empty: false, amount: 10, deal: false, cpus: 3, power: 'auto', slots: {}, ...read(localStorage, KEY) };
  const keep = () => write(localStorage, KEY, P);

  // ---- エラーの記録 ----
  const errors = [];
  const note = (kind, e) => { errors.push(`${kind}：${String(e?.stack || e?.message || e).slice(0, 400)}`); if (errors.length > 20) errors.shift(); draw(); };
  addEventListener('error', e => note('エラー', e.error || e.message));
  addEventListener('unhandledrejection', e => note('未処理のエラー', e.reason));
  const print = console.error;
  console.error = (...a) => { print.apply(console, a); note('console.error', a.map(x => x?.stack || String(x)).join(' ')); };

  // ================= ゲームの操作 =================
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const friends = () => !!Party.room && !Party.room.local;
  const begun = () => { $('#banner').className = ''; };
  // 遊べる状態の World を返す。タイトルや結果の画面なら、新しく始める
  async function ready() {
    if (!D.world || /^(title|versus|result|standing)$/.test(D.screen) || /^(dead|clear)$/.test(D.world.state)) {
      if (Party.room) Party.leave();
      await D.begin();
      if (D.world) { Game.go(); begun(); }
    }
    if (!D.world) throw new Error('ゲームを始められませんでした');
    if (/^(pause|menu)$/.test(D.screen)) Game.back();
    if (!Party.match) Game.go();
    adopt(D.world);
    return D.world;
  }
  // 対戦は、CPUだけの部屋ですぐ始める。3、2、1 は飛ばす
  async function versus(n = P.cpus, power = P.power, min = null) {
    if (Party.room) Party.leave();
    Party.alone();
    const r = Party.room;
    r.setOpts({ cpu: power, ...(VS.minutes.includes(min) ? { min } : {}) });
    while (r.players.length <= n) r.addCpu();
    while (r.players.length > n + 1) r.kick(r.players.at(-1).id);
    await Party.go();
    if (!Party.match) throw new Error('対戦を始められませんでした');
    Party.match.count = 0.601;
    if (!D.rate) setRate(1); // 止めたままだと始まらない
    for (let i = 0; i < 100 && Party.match.count > 0; i++) await wait(16);
    begun();
    adopt(D.world);
    return D.world;
  }
  // 新しい World に、パネルの設定をかける
  const queue = []; // 次の候補に出すカード
  let seen = null;
  function adopt(w) {
    if (!w || w === seen) return;
    seen = w;
    const choices = w.choices.bind(w), spawns = w.updateSpawns.bind(w), move = w.moveEnemy.bind(w), practice = w.practice;
    w.choices = n => {
      const mine = queue.splice(0);
      return mine.length ? [...mine, ...choices(n).filter(c => !mine.some(m => m.id === c.id))].slice(0, Math.max(mine.length, w.s.choices)) : choices(n);
    };
    w.updateSpawns = dt => { if (!P.empty) spawns(dt); };
    w.moveEnemy = (e, dt) => { if (!P.still) move(e, dt); };
    Object.defineProperty(w, 'practice', { get: () => P.god || practice, configurable: true });
    meter.log = [];
  }
  // 持ちものを直接書きかえたあとの、つじつま合わせ
  function fix(w) {
    w.drones = []; w.mines = []; w.puddles = []; w.links = [];
    w.allies = w.allies.filter(a => w.weapons[a.kind]);
    w.main = null; w.refresh(); Game.redraw();
  }
  let last = 1;
  function setRate(v) {
    if (v !== 1 && friends()) { toast('友だちとの対戦では、時間の速さは変えられません'); return; }
    D.rate = v;
    if (v) last = v;
    draw();
  }
  const stop = () => setRate(D.rate ? 0 : last);
  const step = () => { if (friends()) return; D.rate = 0; D.nudge++; };
  const flip = k => { P[k] = !P[k]; keep(); draw(); };
  // 無敵や復活を無視して、かならず倒す
  function knock(w, by = null) { const g = P.god; P.god = false; w.inv = 0; w.specials.revive = 0; w.hurt(1e9, by); P.god = g; }

  // ---- 持ちもの ----
  const kind = id => (UNIONS[id] ? 'union' : Items.kindOf(id));
  const bag = (w, id) => ({ atk: w.weapons, sts: w.passives, sp: w.specials })[kind(id)];
  const level = (w, id) => bag(w, id)?.[id] || 0;
  const def = id => UNIONS[id] || WEAPONS[id] || PASSIVES[id] || SPECIALS[id] || MOODS[id] || JAMS[id];
  function cardOf(w, id) {
    const k = kind(id), d = def(id), lv = k === 'union' ? 1 : level(w, id) + 1;
    if (k === 'atk' && lv > MAX_LV && !w.solo) return { type: 'evolve', id, lv: MAX_LV + 1, line: d.line || w.main || 'speed', w: 1 };
    return { type: { atk: 'weapon', sts: 'passive', sp: 'special' }[k] || k, id, lv: k === 'sts' ? Math.min(MAX_LV, lv) : lv, line: id === 'major' ? w.main || 'speed' : d.line || null, w: 1 };
  }
  function give(w, id) {
    const c = cardOf(w, id);
    if (P.deal) { const i = queue.findIndex(q => q.id === id); if (i >= 0) queue.splice(i, 1); else if (queue.length < 5) queue.push(c); return; }
    if (MOODS[id]) { w.heat = Math.min(HEAT.max, Math.max(HEAT.min, w.heat + MOODS[id].step)); w.refresh(); Game.redraw(); return; }
    if (id === 'solo') { if (!w.solo) w.goSolo([Object.keys(w.weapons).at(-1)]); Game.redraw(); return; }
    if (UNIONS[id]) {
      if (w.unions[id]) return;
      for (const x of UNIONS[id].of) { drop(w, Object.keys(w.unions).find(u => UNIONS[u].of.includes(x))); w.weapons[x] = Math.max(w.weapons[x] || 0, 3); }
    }
    if (c.type === 'evolve' && w.evolved[id]) { // 打鍵弾は、押すたびに進化の系統が変わる
      if (id !== 'shot') return;
      const ks = Object.keys(LINES); c.line = ks[(ks.indexOf(w.evolved[id]) + 1) % ks.length];
    }
    if (c.type === 'passive' && level(w, id) >= MAX_LV) return;
    w.apply(c); Game.redraw();
  }
  function drop(w, id) {
    if (!id) return;
    const own = bag(w, id);
    if (UNIONS[id]) { if (!w.unions[id]) return; delete w.unions[id]; for (const x of UNIONS[id].of) delete w.fused[x]; } else if (MOODS[id]) { w.heat = Math.min(HEAT.max, Math.max(HEAT.min, w.heat - MOODS[id].step)); } else if (id === 'solo') w.solo = false;
    else if (w.evolved[id]) delete w.evolved[id];
    else if (own?.[id] > 1) own[id]--;
    else if (own?.[id] && id !== 'shot') { for (const u in w.unions) if (UNIONS[u].of.includes(id)) drop(w, u); delete own[id]; }
    fix(w);
  }
  function empty(w) {
    Object.assign(w, { weapons: { shot: 1 }, passives: {}, evolved: {}, unions: {}, fused: {}, lineBonus: {}, specials: w.vs ? { watch: 1 } : {}, solo: false, heat: 0, mirrors: 0, allies: [] });
    queue.length = 0; fix(w);
  }
  const evolveAll = w => { w.refresh(); for (const id in w.weapons) if (w.canEvolve(id)) w.evolved[id] = WEAPONS[id].line || w.main; };
  // 系統をそろえた、育ちきった構成
  function build(w, line) {
    empty(w);
    const of = set => Object.keys(set).filter(id => set[id].line === line), top = (ids, n) => Object.fromEntries(ids.slice(0, n).map(id => [id, MAX_LV]));
    const atk = of(WEAPONS).slice(0, 4);
    w.weapons = { shot: MAX_LV, ...top(atk, 4) };
    w.passives = top([...new Set([...atk.map(id => WEAPONS[id].pair), ...of(PASSIVES), 'atk', 'mag'])].filter(id => PASSIVES[id]), 5);
    evolveAll(w); fix(w); w.hp = w.maxHp;
  }

  // ---- 敵 ----
  function pour(w, k, n) { for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, d = 330 + Math.random() * 260; w.spawn(k, Math.cos(a) * d, Math.sin(a) * d, { age: 1 }); } }
  function noBoss(w) { if (w.boss) w.boss.dead = true; w.enemies = w.enemies.filter(e => !e.boss); w.boss = null; $('#boss').hidden = true; }
  function boss(w) { noBoss(w); w.spawnBoss(); }
  function wave(w, i) { noBoss(w); w.enemies = []; w.wave = i; w.waveT = 0; w.t = i * 90 + 1; w.keyTimes = []; w.planWave(); Game.banner(WAVES[i].name, `第${i + 1}波「${w.feel.name}」`); }
  function tide(w, name) { w.tides = [[0, name, { rush: 2, calm: 0.35 }[name]]]; w.tide = [0, '', 1]; }
  function dummies(w) {
    w.enemies = w.enemies.filter(e => e.boss);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; w.spawn('tank', Math.cos(a) * 210, Math.sin(a) * 210, { hp: 1e12, max: 1e12, spd: 0, age: 1, dmg: 0, ar: 0, mr: 0 }); }
  }

  // ================= 状態の保存と復元 =================
  function grab() {
    const w = D.world, m = Party.match, r = Party.room;
    if (!w || !/^(run|down)$/.test(w.state) || /^(title|versus|result|standing)$/.test(D.screen) || friends()) return null;
    const s = Snapshot.take(w);
    s.at = D.cursor; s.diff = w.difficulty;
    if (D.screen === 'level') s.n.pendingLevels++; // 選んでいる途中なら、もう一度選べるように
    if (D.screen === 'chest') s.n.pendingChests++;
    if (m && r) s.party = { n: r.players.length - 1, cpu: r.opts.cpu, min: r.opts.min, left: Math.round(m.left) };
    return s;
  }
  async function restore(s) {
    const p = s.party;
    if (p) await versus(Math.min(7, Math.max(1, p.n | 0)), Object.hasOwn(VS.cpu, p.cpu) ? p.cpu : 'auto', p.min);
    else {
      if (Party.room) Party.leave();
      const diff = store.difficulty;
      if (Object.hasOwn(Dopa.DIFFICULTY, s.diff)) store.difficulty = s.diff;
      try { await D.begin(); } finally { store.difficulty = diff; }
      if (!D.world) throw new Error('ゲームを始められませんでした');
      Game.go(); begun();
    }
    adopt(D.world);
    Snapshot.put(D.world, s);
    if (!D.world.boss) $('#boss').hidden = true;
    if (p && Number.isFinite(p.left)) Party.room.left = Math.max(1, p.left);
    if (Number.isFinite(s.at) && s.at > 0 && s.at < 5000) D.seek(s.at | 0);
    Game.redraw(); draw();
  }
  function save(k) {
    const s = grab();
    if (!s) { toast('遊んでいる途中だけ保存できます'); return; }
    P.slots[k] = s; keep(); toast(`状態${k}に保存しました`);
  }
  async function back(k) { if (P.slots[k]) await restore(P.slots[k]); else toast(`状態${k}は空です`); }
  // 読み直したとき、続きから始める
  addEventListener('pagehide', () => { const s = P.resume && grab(); if (s) write(sessionStorage, RESUME, s); else try { sessionStorage.removeItem(RESUME); } catch { /* なくてよい */ } });

  const brief = s => `${s.party ? '対戦　' : ''}第${s.n.wave + 1}波　Lv${s.n.level}　敵${(s.foes?.length || 0) + (s.boss ? 1 : 0)}`;
  const names = w => [
    ...Object.keys(w.unions).map(k => UNIONS[k].name), ...[...Object.keys(w.weapons), ...Object.keys(w.passives)].map(id => `${Items.ownedName(w, id)} Lv${level(w, id)}`),
    ...Object.keys(w.specials).filter(k => w.specials[k]).map(k => `${SPECIALS[k].name}×${w.specials[k]}`), ...(w.heat ? [`敵の勢い${w.heat}`] : []),
  ].join('、');
  function report() {
    const w = D.world, s = grab(), words = memo.value.trim();
    return [
      '【ドパタイピング デバッグ報告】', words && `気づいたこと：${words}`,
      `画面：${D.screen}　${innerWidth}x${innerHeight}（倍率${devicePixelRatio}${P.open ? `、パネルの分${WIDTH}せまい` : ''}）　時間×${D.rate}${P.god ? '　無敵' : ''}${P.auto ? `　自動打鍵${P.kpm}` : ''}`,
      `ブラウザ：${navigator.userAgent}`, `重さ：${perf.text}`,
      w && `状態：${w.vs ? '対戦　' : ''}第${w.wave + 1}波「${w.feel.name}」 ${mmss(w.t)}　Lv${w.level}　HP${Math.ceil(w.hp)}/${w.maxHp}　打/分${Math.round(w.spd)}　敵${w.enemies.length}体　スコア${fmt(w.stats.score)}`,
      w && `持ちもの：${names(w)}`, `エラー：${errors.length ? `\n${errors.join('\n')}` : 'なし'}`,
      s && `状態コード：\n${JSON.stringify(s)}`,
    ].filter(Boolean).join('\n');
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); toast('コピーしました。そのまま貼り付けて送れます'); } catch { code.value = text; code.focus(); code.select(); toast('下の欄に出しました。Ctrl + C でコピーしてください', 5000); }
  }

  // ================= 計測 =================
  const perf = {
    list: [], text: '−', at: 0,
    tick(now, ms) {
      this.list.push(ms); if (this.list.length > 120) this.list.shift();
      if (now - this.at < 400) return;
      this.at = now;
      const s = [...this.list].sort((a, b) => a - b), mean = s.reduce((a, b) => a + b, 0) / s.length;
      this.text = `${Math.round(1000 / mean)}コマ/秒　遅いとき${s[Math.floor(s.length * 0.95)].toFixed(0)}ms`;
      draw();
    },
  };
  // 武器ごとの、直近3秒のダメージ（ゲームの中の1秒あたり）
  const OTHER = { fever: 'ドパ解放', loop: '周回', counter: '守りの反撃', revive: '復活', soul: '仲間' };
  const meter = {
    log: [],
    rows(w) {
      const now = { t: w.t, dmg: { ...w.stats.dmg } };
      if (this.log.length && now.t < this.log.at(-1).t) this.log = [];
      if (!this.log.length || now.t > this.log.at(-1).t) this.log.push(now);
      while (this.log.length > 2 && now.t - this.log[1].t >= 3) this.log.shift();
      const old = this.log[0], sec = Math.max(0.5, now.t - old.t);
      return Object.keys(now.dmg).map(k => [k, (now.dmg[k] - (old.dmg[k] || 0)) / sec]).filter(r => r[1] > 0).sort((a, b) => b[1] - a[1]);
    },
  };
  function probe(g, w) {
    const ring = (x, y, r, c) => { g.strokeStyle = c; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke(); };
    g.save(); g.lineWidth = 1.5; g.globalAlpha = 0.9;
    ring(0, 0, CORE_R, '#f4ff3a');
    for (const e of w.enemies) ring(e.x, e.y, e.r, e.kind === 'shot' ? '#ff9a2e' : '#35d0ff');
    for (const a of w.allies) if (Number.isFinite(a.x)) ring(a.x, a.y, 14, '#3dffa2');
    g.restore();
  }

  // ---- 自動で打つ ----
  let debt = 0, pickT = 0;
  function play(dt) {
    const w = D.world;
    if (!P.auto || !w) { debt = 0; return; }
    if (D.screen === 'play' && w.state === 'run') {
      const before = w.stats.keys + w.stats.misses;
      for (debt = Math.min(debt + (dt * D.rate * P.kpm) / 60, 30); debt >= 1 && D.screen === 'play' && w.state === 'run'; debt--) D.type(Math.random() * 100 < P.miss ? (D.matcher.nextKey === '%' ? '#' : '%') : D.matcher.nextKey);
      if (debt > 5 && w.stats.keys + w.stats.misses === before) debt = 0; // まだ始まっていない
      if (P.pick && D.rate) { if (w.burstReady && w.enemies.length > 12) w.burst(); if (w.pendingLevels + w.pendingChests) D.openPending(); }
      return;
    }
    if (!P.pick || !D.rate || (pickT += dt) < 0.15) return;
    pickT = 0;
    const any = q => { const l = $$(q); l[(Math.random() * l.length) | 0]?.click(); };
    if (/^(level|chest)$/.test(D.screen)) any(`#${D.screen} .card:not(.picked, .gone)`);
    if (D.screen === 'keep') { if ($('#keep-ok').disabled) any('#keep .mat'); else $('#keep-ok').click(); }
  }

  // ================= パネル =================
  const live = []; // 描きかえのたびに呼ぶもの
  const run = async fn => { try { await fn(); } catch (e) { toast(e.message || String(e)); console.error(e); } draw(); };
  function act(label, fn, { cls = '', title = '', on = null } = {}) {
    const b = Object.assign(el('button', cls, label), { type: 'button', title });
    b.onclick = () => { b.blur(); run(fn); };
    if (on) live.push(() => b.classList.toggle('on', !!on()));
    return b;
  }
  const put = (node, t) => { if (node.textContent !== t) node.textContent = t; };
  const world = fn => async () => fn(await ready()); // ゲームの中で何かするボタン
  const sw = (label, k, title) => act(label, () => flip(k), { on: () => P[k], title, cls: 'sw' });
  const one = (list, k) => list.map(([v, name]) => act(name, () => { P[k] = v; keep(); }, { on: () => P[k] === v })); // どれか1つを選ぶ
  const row = (...kids) => el('div', 'row', ...kids);
  const box = (title, ...kids) => el('section', '', el('h3', '', title), ...kids);
  function slide(label, k, min, max, by, unit) {
    const i = Object.assign(el('input'), { type: 'range', min, max, step: by, value: P[k] }), v = el('output', '', `${P[k]}${unit}`);
    i.oninput = () => { P[k] = +i.value; v.textContent = `${P[k]}${unit}`; keep(); };
    i.onchange = () => i.blur();
    return el('label', 'slide', el('span', '', label), i, v);
  }

  // ---- 進行 ----
  const raise = n => world(w => { w.level += n; w.pendingLevels += n; w.refresh(); });
  const flow = el('div', '',
    box('場面', row(...WAVES.map((x, i) => act(`第${i + 1}波`, world(w => wave(w, i)), { title: x.name, on: () => D.world?.wave === i }))),
      row(act('ボスを出す', world(boss)), act('ラッシュ', world(w => tide(w, 'rush'))), act('静かな時間', world(w => tide(w, 'calm'))))),
    box('自機', row(act('レベル+1', raise(1)), act('+5', raise(5)), act('宝箱', world(w => { w.pendingChests++; })), act('ゲージ満タン', world(w => { w.gauge = 130; }))),
      row(act('HP全回復', world(w => { w.hp = w.maxHp; })), act('HPを1に', world(w => { w.hp = 1; })), act('コンボ+100', world(w => { w.combo += 100; w.clean = 100; }))),
      row(act('やられる', world(w => knock(w))), act('クリアする', world(w => { if (w.vs) Party.room.left = 0.1; else { w.state = 'clear'; w.emit('clear'); } })), act('タイトルへ', () => { if (Party.room) Party.leave(); Game.quit(); }))),
    box('自動で打つ', row(sw('自動打鍵', 'auto', 'F7'), sw('強化も自動で選ぶ', 'pick')), slide('速さ', 'kpm', 30, 800, 10, '打/分'), slide('ミス', 'miss', 0, 30, 1, '%')),
    box('ほかの画面に切り替えたとき', row(sw('ゲームを止めない', 'awake'))));

  // ---- 持ちもの ----
  const icon = id => (UNIONS[id] ? Items.pairCap(UNIONS[id].of) : Items.cap(kind(id), def(id).line ? LINES[def(id).line].color : { sp: '#ffd84a', jam: '#ff5252' }[kind(id)] || '#ddd7e6', def(id).icon));
  function tile(id) {
    const name = def(id).name, lv = el('i'), b = el('button', 'tile', icon(id), el('span', '', name), lv);
    b.type = 'button'; b.title = `${name}（${id}）　クリックで増やす／右クリックで減らす`;
    b.onclick = () => { b.blur(); run(world(w => give(w, id))); };
    b.oncontextmenu = e => { e.preventDefault(); run(world(w => drop(w, id))); };
    live.push(() => {
      const w = D.world, next = queue.some(c => c.id === id), n = !w ? 0 : UNIONS[id] ? +!!w.unions[id] : MOODS[id] ? Math.max(0, w.heat * MOODS[id].step) : id === 'solo' ? +w.solo : level(w, id);
      b.classList.toggle('on', n > 0); b.classList.toggle('next', next);
      put(lv, next ? '次' : !n ? '' : UNIONS[id] ? '合体' : `${w.evolved[id] ? '極' : ''}${n}`);
    });
    return b;
  }
  const tiles = set => el('div', 'tiles', ...Object.keys(set).map(tile));
  const items = el('div', '',
    box('系統をそろえた完成形', row(...Object.keys(LINES).map(k => act(LINES[k].name, world(w => build(w, k))))),
      row(act('攻撃を全部Lv5', world(w => { for (const id in WEAPONS) w.weapons[id] = MAX_LV; fix(w); })), act('全部進化', world(w => { evolveAll(w); fix(w); })), act('全部手放す', world(empty)))),
    box('クリックしたら（右クリックで減らす）', row(act('すぐ持つ', () => { P.deal = false; queue.length = 0; keep(); }, { on: () => !P.deal }), act('次の候補に出す', () => { P.deal = true; keep(); }, { on: () => P.deal }),
      act('カードを開く', world(w => { w.pendingLevels++; if (D.screen === 'play') D.openPending(); }), { title: '選んだものを候補に並べて、レベルアップの画面を開く' }))),
    box('攻撃', tiles(WEAPONS)), box('ステータス', tiles(PASSIVES)), box('合体', tiles(UNIONS)), box('特別強化', tiles(SPECIALS)), box('敵の勢い', tiles(MOODS)));

  // ---- 敵 ----
  const FOES = { drone: 'ふつう', weaver: 'ゆらゆら', splitter: '分裂', mini: '小さい', tank: '硬い', shooter: '撃つ', swift: '速い', gold: '金' };
  const dps = el('div', 'dps');
  live.push(() => {
    const w = D.world;
    if (P.tab !== 'foes') return;
    const rows = w ? meter.rows(w).slice(0, 8) : [];
    if (!rows.length) { dps.replaceChildren(el('p', '', '敵に当てると、武器ごとの1秒あたりのダメージが出ます')); return; }
    dps.replaceChildren(...rows.map(([k, v]) => {
      const n = el('div', '', el('i'), el('span', '', WEAPONS[k] ? Items.ownedName(w, k) : OTHER[k] || k), el('b', '', fmt(v)));
      n.style.setProperty('--w', `${(v / rows[0][1]) * 100}%`); n.style.setProperty('--c', WEAPONS[k]?.line ? LINES[WEAPONS[k].line].color : '#a7a0b3');
      return n;
    }));
  });
  const foes = el('div', '',
    box('敵を出す', row(...one([1, 10, 50, 150].map(n => [n, `${n}体ずつ`]), 'amount')),
      row(...Object.keys(ENEMIES).filter(k => k !== 'boss' && k !== 'shot').map(k => act(FOES[k] || k, world(w => pour(w, k, P.amount)), { title: k }))),
      row(act('全部消す', world(w => { w.enemies = w.enemies.filter(e => e.boss); })), act('動かない的を並べる', world(dummies), { title: 'ダメージを比べるとき用。倒れず、攻撃もしない' }))),
    box('ふるまい', row(sw('敵を止める', 'still'), sw('新しく出さない', 'empty'), sw('当たり判定', 'hit'))), box('直近3秒のダメージ（1秒あたり）', dps));

  // ---- 対戦 ----
  const match = fn => async () => { if (!Party.match || Party.match.over) await versus(); else if (D.screen === 'menu') Game.back(); await fn(Party.match, D.world, Party.room); };
  const rival = r => r.players.filter(p => p.id !== r.me && !p.gone).at(-1);
  const some = list => list[(Math.random() * list.length) | 0];
  const party = el('div', '',
    box('CPU戦をすぐ始める', row(...one([1, 3, 5, 7].map(n => [n, `${n}人`]), 'cpus')), row(...one(Object.entries(VS.cpu).map(([k, v]) => [k, v[0]]), 'power')), row(act('始める', () => versus(), { cls: 'main' }))),
    box('妨害を受ける', row(...Object.keys(JAMS).filter(k => !JAMS[k].self).map(k => act(JAMS[k].name, match((m, w, r) => m.event(rival(r).id, { t: 'jam', id: k, spd: w.spd * 2 + 200, clean: 100 }))))),
      row(act('妨害を消す', match(m => { m.jams.clear(); m.dreaming = false; Audio.hush(); Game.R.backdrop = null; })), act('リフレクター+1', match((m, w) => { w.mirrors++; Game.redraw(); })))),
    box('できごと', row(act('敵が30体届く', match((m, w, r) => { const from = r.players.filter(p => p.id !== r.me); for (const p of from) m.event(p.id, { t: 'foes', list: Array.from({ length: Math.ceil(30 / from.length) }, () => [some(['drone', 'swift', 'weaver', 'tank']), 0]) }); })),
      act('相手を倒した', match((m, w, r) => m.event(rival(r).id, { t: 'ko', by: r.me, kos: 2 }))), act('相手にやられる', match((m, w, r) => knock(w, { from: rival(r).id }))), act('オウムに話させる', match(m => m.speak())), act('のこり10秒', match((m, w, r) => { r.left = 10; })))),
    el('p', '', 'デバッグ中は、ふつうの友だちの部屋には入れません。2つのタブをデバッグで開けば、通信も試せます。'));

  // ---- 状態と報告 ----
  const memo = Object.assign(el('textarea'), { rows: 2, placeholder: '例：ボスが出たとき、文字が読みにくい', spellcheck: false });
  const code = Object.assign(el('textarea', 'code'), { rows: 3, placeholder: '報告か状態コードを貼り付ける', spellcheck: false });
  const log = el('pre');
  live.push(() => { put(log, errors.join('\n') || 'エラーはありません'); log.classList.toggle('bad', !!errors.length); });
  const slot = k => { const s = el('small'); live.push(() => put(s, P.slots[k] ? brief(P.slots[k]) : '空')); return el('div', 'slot', el('b', '', `状態${k}`), s, act('保存', () => save(k)), act('戻す', () => back(k))); };
  const state = el('div', '',
    box('状態を保存して、何度でもやり直す', slot('1'), slot('2'), slot('3'), row(sw('読み直したら、続きから始める', 'resume', 'ファイルを直して F5 を押すと、いまの場面に戻る'))),
    box('報告をつくる', memo, row(act('報告をコピー', () => copy(report()), { cls: 'main' })), el('p', '', '画面の様子、持ちもの、エラー、状態コードが入ります。打っている文章は入りません。')),
    box('貼り付けて再現する', code, row(act('この状態で始める', async () => { const s = Snapshot.parse(code.value); if (s) await restore(s); else toast('状態コードが見つかりませんでした'); }))),
    box('エラー', log),
    box('片づけ', row(act('図鑑を空にする', () => { store.dex = {}; Dopa.UI.save(); toast('デバッグ用の図鑑を空にしました'); }), act('デバッグをやめる', () => { location.href = location.pathname; }))));

  // ---- 組み立て ----
  const TABS = { flow: ['進行', flow], items: ['持ちもの', items], foes: ['敵', foes], party: ['対戦', party], state: ['状態と報告', state] };
  const HOT = { F2: ['開閉', () => toggle()], F3: ['止める', stop], F4: ['1コマ', step], F7: ['自動', () => flip('auto')], F8: ['無敵', () => flip('god')], F9: ['保存', () => save('1')], F10: ['戻す', () => back('1')] };
  const stat = el('p', 'stat'), body = el('div', 'body', ...Object.values(TABS).map(t => t[1]));
  const panel = el('aside', '',
    el('header', '', el('h2', '', 'デバッグ'), stat, act('閉じる', () => toggle())),
    el('div', 'tools', act('止める', stop, { on: () => !D.rate }), act('1コマ', step), ...[0.25, 0.5, 1, 2, 4, 8].map(v => act(`×${v}`, () => setRate(v), { on: () => D.rate === v }))),
    el('div', 'tools', sw('無敵', 'god'), sw('自動打鍵', 'auto'), act('状態1に保存', () => save('1')), act('状態1に戻す', () => back('1'))),
    el('nav', '', ...Object.entries(TABS).map(([k, t]) => act(t[0], () => { P.tab = k; keep(); body.scrollTop = 0; }, { on: () => P.tab === k }))), body,
    el('footer', '', ...Object.entries(HOT).map(([k, t]) => el('span', '', el('kbd', '', k), t[0]))));
  panel.id = 'dbg';
  const tab = Object.assign(el('button'), { id: 'dbg-tab', type: 'button', onclick: () => { tab.blur(); toggle(); } });
  // パネルの中で打ったキーは、ゲームに渡さない
  for (const type of ['keydown', 'keyup', 'keypress']) panel.addEventListener(type, e => e.stopPropagation());
  function toggle() { P.open = !P.open; keep(); draw(); }
  function draw() {
    document.documentElement.classList.toggle('dbg-open', P.open); panel.hidden = !P.open; tab.hidden = P.open;
    if (D.inset !== (P.open ? WIDTH : 0)) { D.inset = P.open ? WIDTH : 0; dispatchEvent(new Event('resize')); } // ゲームの広さが変わった
    D.awake = P.awake; Game.R.probe = P.hit ? probe : null;
    const w = D.world, on = [D.rate !== 1 && (D.rate ? `×${D.rate}` : '停止中'), P.god && '無敵', P.auto && '自動', errors.length && `エラー${errors.length}`].filter(Boolean);
    put(tab, ['デバッグ F2', ...on].join('　')); tab.classList.toggle('bad', !!errors.length);
    if (!P.open) return;
    put(stat, `${perf.text}${w ? `\n敵${w.enemies.length}　弾${w.bullets.length + w.missiles.length}` : ''}${errors.length ? `${w ? '　' : '\n'}エラー${errors.length}` : ''}`);
    for (const k in TABS) TABS[k][1].hidden = k !== P.tab;
    for (const f of live) f();
  }
  addEventListener('keydown', e => {
    if (!HOT[e.key] || e.ctrlKey || e.altKey || e.metaKey) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (!e.repeat || e.key === 'F4') run(HOT[e.key][1]);
  }, true);

  document.documentElement.append(panel, tab); // ゲーム（body）の外に置く
  let prev = performance.now();
  requestAnimationFrame(function loop(now) {
    const ms = now - prev; prev = now;
    adopt(D.world);
    if (ms > 0) { play(Math.min(0.05, ms / 1000)); perf.tick(now, ms); }
    requestAnimationFrame(loop);
  });
  draw();
  const s = P.resume && read(sessionStorage, RESUME);
  if (s?.v === 1 && D.screen === 'title') run(async () => { await restore(s); toast('読み直す前の続きから始めました'); });
  Dopa.Debug = { P, errors, grab, restore, report, versus, setRate };
})();
