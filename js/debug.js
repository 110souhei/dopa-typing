// デバッグモード。URL に ?debug を付けたとき（手元のファイルなら F2 でも）だけ読み込まれる、開発用のパネル。
(() => {
  'use strict';
  const Dopa = globalThis.Dopa;
  const { debug: D, Game, Party, Items, Snapshot, Loadout, Jams, Parrot, Perch, Audio, CPUS, WEAPONS, PASSIVES, SPECIALS, UNIONS, MOODS, JAMS, LINES, ENEMIES, WAVES, VS, MAX_LV, CORE_R, UI: { $, $$, el, fmt, mmss, store, toast } } = Dopa;
  document.head.append(Object.assign(el('link'), { rel: 'stylesheet', href: 'css/debug.css' }));

  const WIDTH = 388; // パネルの幅。css/debug.css と同じ
  const KEY = 'dopa-typing-debug-panel', RESUME = 'dopa-typing-debug-resume';
  const read = (box, key) => { try { return JSON.parse(box.getItem(key)); } catch { return null; } };
  const write = (box, key, v) => { try { box.setItem(key, JSON.stringify(v)); } catch { /* 保存できなくても使える */ } };
  // パネルの設定。読み直しても残る
  const P = { open: true, tab: 'flow', auto: false, kpm: 200, miss: 3, pick: true, god: false, hit: false, awake: true, resume: true, still: false, empty: false, amount: 10, cat: 'atk', hold: true, jam: 100, cpus: 3, power: 'auto', slots: {}, ...read(localStorage, KEY) };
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
  const queue = []; // 次の候補に出すアイテムのID
  let seen = null;
  function adopt(w) {
    if (!w || w === seen) return;
    seen = w;
    const { apply, goSolo } = w, choices = w.choices.bind(w), spawns = w.updateSpawns.bind(w), move = w.moveEnemy.bind(w), practice = w.practice;
    w.choices = n => {
      const ids = queue.splice(0), extra = ids.map(jamId).filter(Boolean), mine = ids.filter(id => !jamId(id)).map(id => cardOf(w, id));
      const out = mine.length ? [...mine, ...choices(n).filter(c => !mine.some(m => m.id === c.id))].slice(0, Math.max(mine.length, w.s.choices)) : choices(n);
      extra.forEach((id, i) => { if (out[i]) out[i].jam = id; }); // 妨害は、おまけとして左のカードから付ける
      return out;
    };
    w.updateSpawns = dt => { if (!P.empty) spawns(dt); };
    w.moveEnemy = (e, dt) => { if (!P.still) move(e, dt); };
    Object.defineProperty(w, 'practice', { get: () => P.god || practice, configurable: true });
    // カードで取ったものも、あとで取り消せるようにする
    w.apply = c => { hist.save(w); if (c.type === 'union') Loadout.set(w, c.id, 1); apply.call(w, c); };
    w.goSolo = ids => { hist.save(w); return goSolo.call(w, ids); };
    meter.log = []; hist.reset();
    if (w.vs) D.curse = null;
    else { Object.assign(alone, { jams: new Jams({ keys: () => w.stats.keys }), perch: new Perch($('#parrot')), parrot: new Parrot() }); $('#parrot').hidden = true; D.curse = alone; }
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
  const hist = new Loadout.History(); // 取り消しの記録
  // リフレクターのIDは合体と重なるので、パネルの中では mirrors と呼ぶ
  const jamId = id => (id === 'mirrors' ? 'mirror' : JAMS[id] && id !== 'mirror' ? id : null);
  const def = id => (jamId(id) ? JAMS[jamId(id)] : null) || UNIONS[id] || WEAPONS[id] || PASSIVES[id] || SPECIALS[id] || MOODS[id] || MOODS.taunt; // heat は挑発のアイコン
  const level = (w, id) => w.weapons[id] || w.passives[id] || 0;
  function cardOf(w, id) {
    if (UNIONS[id] || MOODS[id]) return { type: UNIONS[id] ? 'union' : 'mood', id, lv: 1, w: 1 };
    const atk = !!WEAPONS[id], line = def(id).line || null, lv = (atk || PASSIVES[id] ? level(w, id) : w.specials[id] || 0) + 1;
    if (atk && lv > MAX_LV && !w.solo) return { type: 'evolve', id, lv: MAX_LV + 1, line: line || w.main || 'speed', w: 1 };
    return { type: atk ? 'weapon' : PASSIVES[id] ? 'passive' : 'special', id, lv: PASSIVES[id] ? Math.min(MAX_LV, lv) : lv, line: id === 'major' ? w.main || 'speed' : line, w: 1 };
  }
  function nominate(id) {
    const i = queue.indexOf(id);
    if (i >= 0) queue.splice(i, 1); else if (queue.length >= 5) toast('候補は5枚までです'); else if (jamId(id) && !fighting()) toast('おまけの妨害は、対戦中だけ付けられます'); else queue.push(id);
  }
  function rewind(way) { if (D.world && hist[way](D.world)) Game.redraw(); else toast(way === 'undo' ? 'もう取り消すものがありません' : 'やり直すものがありません'); }

  // ---- 妨害を自分にかける。対戦でも、ひとりでも使える ----
  const cursed = new Set(); // パネルからかけたもの
  const fighting = () => !!Party.match && !Party.match.over;
  // ひとりのときに、対戦（Match）の代わりに妨害を見せる係
  const alone = { jams: null, perch: null, parrot: null, talkT: 0, dream(offer) { return this.jams.dream(offer, D.world); }, paint() { this.jams.paint(Game.R); } };
  const jams = () => (fighting() ? Party.match.jams : D.curse?.jams);
  const hit = id => { const j = jams(); return !!j && (id === 'dream' ? j.dreaming : !!j.on[id]); };
  function curse(id) {
    cursed.add(id); jams().remove(id); jams().add(id, P.jam / 100);
    if (id === 'lies') (fighting() ? Party.match : alone).talkT = 1.4;
    Audio.sfx.jam(); Game.banner(JAMS[id].name, P.hold ? '取り消すまで続く' : '本番と同じ長さ', 'jam');
  }
  function lift(id) { cursed.delete(id); jams()?.remove(id); if (id === 'tiger') Audio.hush(); }
  const crowd = () => [{ id: 'me', name: 'あなた', score: D.world.stats.score }, ...CPUS.slice(0, 4).map((c, i) => ({ id: c.name, name: c.name, score: 900 * (i + 1) }))].map((p, i) => ({ level: 4 + i * 2, hp: 90 - i * 20, max: 100, spd: 120 + i * 45, kos: i % 3, deaths: i % 2, gone: false, down: false, ...p }));
  function haunt(dt) {
    const w = D.world, j = jams();
    if (!j) return;
    const on = w?.state === 'run' && !/^(title|versus|result|standing)$/.test(D.screen);
    if (!on) { if (!fighting() && (Object.keys(j.on).length || j.dreaming)) { j.clear(); $('#parrot').hidden = true; } return; }
    for (const id of cursed) {
      if (!hit(id)) { if (!P.hold) cursed.delete(id); else if (D.screen === 'play') j.add(id, P.jam / 100); }
      const x = j.on[id];
      if (!x) continue;
      if (id === 'drunk' || id === 'dark') x.k = P.jam / 100;
      if (P.hold && x.t > x.sec - 2) x.t = id === 'tiger' ? 14 : x.sec - 2; // 消えはじめる手前で止める。トラは、手順の説明に戻る
    }
    if (fighting() || D.screen !== 'play') return;
    dt *= D.rate; j.tick(dt, Game.R);
    if ($('#parrot').hidden === j.wild) $('#parrot').hidden = !j.wild;
    if (!j.wild) return;
    alone.perch.wild = true; alone.perch.tick(dt);
    if ((alone.talkT -= dt) <= 0) { alone.talkT = 2.3; alone.perch.say(alone.parrot.say(crowd(), 'me', true).text, 1.9); }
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
    s.at = D.cursor; s.mark = D.mark; s.diff = w.difficulty;
    if (D.screen === 'level') s.n.pendingLevels++; // 選んでいる途中なら、もう一度選べるように
    if (D.screen === 'chest') s.n.pendingChests++;
    if (cursed.size) s.jams = [...cursed];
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
      try { await D.begin(s.mark || 'top'); } finally { store.difficulty = diff; }
      if (!D.world) throw new Error('ゲームを始められませんでした');
      Game.go(); begun();
    }
    adopt(D.world);
    Snapshot.put(D.world, s);
    for (const id of cursed) lift(id);
    for (const id of Array.isArray(s.jams) ? s.jams : []) if (Object.hasOwn(JAMS, id) && !JAMS[id].self) cursed.add(id); // かけなおすのは haunt
    if (!D.world.boss) $('#boss').hidden = true;
    if (p && Number.isFinite(p.left)) Party.room.left = Math.max(1, p.left);
    if (!s.mark && Number.isFinite(s.at) && s.at > 0 && s.at < 5000) D.seek(s.at | 0);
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

  // 対戦中に何かするボタン。対戦でなければ、CPU戦を始めてから
  const match = fn => async () => { if (!Party.match || Party.match.over) await versus(); else if (D.screen === 'menu') Game.back(); await fn(Party.match, D.world, Party.room); };
  const rival = r => r.players.filter(p => p.id !== r.me && !p.gone).at(-1);

  // ---- アイテム ----
  // 持ちものを変えるボタン。変える前を覚えておき、あとで取り消せる
  const change = fn => world(w => { hist.save(w); fn(w); Game.redraw(); });
  const cat = k => P.tab === 'items' && P.cat === k;
  const RED = '#ff5252', GOLD = '#ffd84a', PALE = '#ddd7e6';
  const tone = id => (def(id).line ? LINES[def(id).line].color : jamId(id) ? RED : SPECIALS[id] ? GOLD : PALE);
  const icon = id => (UNIONS[id] ? Items.pairCap(UNIONS[id].of) : Items.cap(id === 'heat' ? 'mood' : jamId(id) ? 'jam' : Items.kindOf(id), tone(id), def(id).icon));
  // 1行に1つ。名前を押すと次のカードの候補に、右の数字を押すとその段になる
  function entry(k, id, name, steps, { state = null, mark = true } = {}) {
    const tag = el('small'), head = el('button', 'head', icon(id), el('span', '', name), tag), r = el('div', 'entry', head, el('div', 'steps', ...steps.map(s => s[0])));
    head.type = 'button'; head.disabled = !mark; if (mark) head.title = `次のカードの候補に入れる／外す（${id}）`;
    head.onclick = () => { head.blur(); run(() => nominate(id)); };
    r.style.setProperty('--c', tone(id));
    live.push(() => { if (!cat(k)) return; const next = queue.includes(id); r.classList.toggle('next', next); put(tag, next ? '候補' : state?.() || ''); });
    return r;
  }
  function item(k, id) {
    const all = Loadout.steps(id), text = v => (WEAPONS[id] && v > MAX_LV ? '極' : all.length === 2 ? ['なし', 'あり'][v] : id === 'heat' && v > 0 ? `+${v}` : String(v));
    const steps = all.map(v => [act(text(v), change(w => Loadout.set(w, id, v)), { cls: v ? '' : 'zero' }), v]);
    live.push(() => {
      if (!cat(k)) return;
      const w = D.world, now = w ? Loadout.at(w, id) : id === 'shot' ? 1 : 0;
      for (const [b, v] of steps) { b.classList.toggle('on', v === now); b.classList.toggle('low', (v > 0 && v < now) || (v < 0 && v > now)); }
      if (WEAPONS[id]) { const lv = w?.weapons[id] || 0, five = steps.find(s => s[1] === MAX_LV)[0]; put(five, w?.solo && lv >= MAX_LV ? `${lv}` : String(MAX_LV)); five.title = w?.solo ? '一本槍：押すたびに上がる' : ''; }
    });
    return entry(k, id, id === 'heat' ? '敵の勢い' : def(id).name, steps, { mark: id !== 'heat' });
  }
  function curseItem(id) {
    const off = act('なし', () => lift(id), { cls: 'zero' }), on = act('かける', world(() => curse(id)), { title: 'もう一度押すと、はじめから' });
    live.push(() => { if (!cat('jam')) return; const x = cursed.has(id) || hit(id); on.classList.toggle('on', x); off.classList.toggle('on', !x); });
    return entry('jam', id, JAMS[id].name, [[off], [on]], { state: () => { const j = jams()?.on[id]; return cursed.has(id) && P.hold ? '続いている' : id === 'dream' ? (hit(id) ? `あと${jams().dreaming}回` : '') : j ? `のこり${Math.ceil(j.sec - j.t)}秒` : ''; } });
  }
  const FOE_JAMS = Object.keys(JAMS).filter(k => !JAMS[k].self), nextBtn = id => act(`${MOODS[id].name}を候補に`, () => nominate(id), { on: () => queue.includes(id) });
  const how = () => el('p', '', '数字＝Lv（0で手放す）　名前＝次のカードの候補に入れる');
  const CATS = {
    atk: ['攻撃', () => [how(), ...Object.keys(WEAPONS).map(id => item('atk', id)),
      row(act('全部Lv5', change(w => { for (const id in WEAPONS) if (Loadout.at(w, id) < MAX_LV) Loadout.set(w, id, MAX_LV); })), act('持っているものを全部進化', change(w => { for (const id in { ...w.weapons }) if (!w.evolved[id]) Loadout.set(w, id, MAX_LV + 1); })), act('攻撃を全部手放す', change(w => { for (const id in { ...w.weapons }) Loadout.set(w, id, id === 'shot' ? 1 : 0); })))]],
    sts: ['ステータス', () => [how(), ...Object.keys(PASSIVES).map(id => item('sts', id)), row(act('全部Lv5', change(w => { for (const id in PASSIVES) Loadout.set(w, id, MAX_LV); })), act('ステータスを全部手放す', change(w => { for (const id in PASSIVES) Loadout.set(w, id, 0); })))]],
    union: ['合体', () => [el('p', '', 'ありにすると、足りない武器も一緒に持ちます'), ...Object.keys(UNIONS).map(id => item('union', id))]],
    sp: ['特別強化', () => [how(), ...Object.keys(SPECIALS).filter(id => !SPECIALS[id].vs).map(id => item('sp', id)), el('h3', '', '挑発と穏便'), item('sp', 'heat'), row(nextBtn('taunt'), nextBtn('calm')), el('h3', '', '対戦用'), ...Object.keys(SPECIALS).filter(id => SPECIALS[id].vs).map(id => item('sp', id))]],
    jam: ['妨害', () => [el('p', '', '自分の画面にかかります（ひとりのときも使えます）'), ...FOE_JAMS.map(curseItem), item('jam', 'mirrors'),
      row(sw('取り消すまで続ける', 'hold', '切ると、本番と同じ長さで終わる'), act('妨害を全部取り消す', () => { for (const id of FOE_JAMS) lift(id); })), slide('強さ', 'jam', 20, 100, 5, '%'), el('p', '', '強さは、酩酊と暗闇に効きます。'),
      el('h3', '', '相手に使う（対戦中）'), row(...FOE_JAMS.map(id => act(JAMS[id].name, match((m, w) => { w.cast(id); const s = m.takeSign(); if (s) Game.banner(...s); }))))]],
  };
  const undoBtn = act('取り消す', () => rewind('undo'), { title: '持ちものを、1つ前に戻す。ゲームの中で選んだカードも戻せる' }), redoBtn = act('やり直す', () => rewind('redo')), openBtn = act('カードを開く', world(w => { w.pendingLevels++; if (D.screen === 'play') D.openPending(); }), { title: '候補に入れたものを並べて、レベルアップの画面を開く' });
  live.push(() => { undoBtn.disabled = !hist.past.length; redoBtn.disabled = !hist.future.length; put(openBtn, queue.length ? `候補${queue.length}枚で開く` : 'カードを開く'); });
  const pages = Object.fromEntries(Object.entries(CATS).map(([k, c]) => [k, el('div', 'page', ...c[1]())]));
  live.push(() => { for (const k in pages) pages[k].hidden = k !== P.cat; });
  const items = el('div', '',
    el('section', '', el('div', 'row tight', undoBtn, redoBtn, act('全部手放す', change(Loadout.empty)), openBtn), el('div', 'row build', el('b', '', '完成形'), ...Object.keys(LINES).map(k => act(LINES[k].name, change(w => Loadout.build(w, k)), { title: '系統をそろえた、育ちきった構成' })))),
    el('div', 'cats', ...Object.entries(CATS).map(([k, c]) => act(c[0], () => { P.cat = k; keep(); }, { on: () => P.cat === k }))), ...Object.values(pages));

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
  const some = list => list[(Math.random() * list.length) | 0];
  const party = el('div', '',
    box('CPU戦をすぐ始める', row(...one([1, 3, 5, 7].map(n => [n, `${n}人`]), 'cpus')), row(...one(Object.entries(VS.cpu).map(([k, v]) => [k, v[0]]), 'power')), row(act('始める', () => versus(), { cls: 'main' }))),
    box('相手から妨害が届く（強さは本番の計算。リフレクターも働く）', row(...Object.keys(JAMS).filter(k => !JAMS[k].self).map(k => act(JAMS[k].name, match((m, w, r) => m.event(rival(r).id, { t: 'jam', id: k, spd: w.spd * 2 + 200, clean: 100 })))))),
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
  const TABS = { flow: ['進行', flow], items: ['アイテム', items], foes: ['敵', foes], party: ['対戦', party], state: ['状態と報告', state] };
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
    const w = D.world, on = [D.rate !== 1 && (D.rate ? `×${D.rate}` : '停止中'), P.god && '無敵', P.auto && '自動', cursed.size && `妨害${cursed.size}`, errors.length && `エラー${errors.length}`].filter(Boolean);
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
    if (ms > 0) { play(Math.min(0.05, ms / 1000)); haunt(Math.min(0.05, ms / 1000)); perf.tick(now, ms); }
    requestAnimationFrame(loop);
  });
  draw();
  const s = P.resume && read(sessionStorage, RESUME);
  if (s?.v === 1 && D.screen === 'title') run(async () => { await restore(s); toast('読み直す前の続きから始めました'); });
  Dopa.Debug = { P, errors, cursed, hist, grab, restore, report, versus, setRate };
})();
