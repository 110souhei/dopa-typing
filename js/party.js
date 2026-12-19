// 対戦の画面と進行。部屋（Room）とゲーム（main.js の Dopa.Game）をつなぐ。
(() => {
  'use strict';
  const Dopa = (globalThis.Dopa ??= {});
  const { Room, Net, Versus, Parrot, Perch, Jams, Game, Source, Items, Audio, JAMS, RIVALS, VS, CPUS, WEAPONS, PASSIVES, SPECIALS, UI: { $, el, fmt, mmss, store, save, toast, pulse } } = Dopa;

  const KEYS = 7000; // 配る文章の長さ（打鍵数）。いちばん長い試合でも打ちきれない量
  const WHY = {
    network: 'つながりませんでした。ネットの状態をたしかめて、もう一度ためしてください', busy: '部屋を作れませんでした。もう一度ためしてください',
    notfound: 'その部屋は見つかりませんでした。コードをたしかめてください', full: 'その部屋は満員です（8人まで）', playing: 'その部屋は対戦中です。終わってから入ってください',
    version: 'ゲームの版が違います。おたがいにページを読み込み直してください', kicked: '部屋から外されました',
  };
  const color = p => RIVALS[p?.color]?.[1] || '#fff';
  const face = (p, cls = '') => { const n = el('span', `face ${cls}`, [...p.name][0]); n.style.setProperty('--c', color(p)); return n; };

  let room = null, match = null, busy = false, elapsed = 1;

  // 全員で共有する文章。最後まで打ったら先頭へ戻る
  class Shared {
    constructor(list, looping) { this.items = Versus.unpack(list); this.looping = looping; this.files = 0; }
    at(i) { return this.items[i % this.items.length]; }
  }
  // 親の文章（または用意した文章）から、配るぶんを切り出す
  function cut(stream) {
    const out = [];
    for (let i = 0, n = 0; n < KEYS && out.length < 4000 && !(stream.len && i >= stream.len); i++) { const it = stream.at(i); n += it.phrase.keys; out.push(it); }
    if (!stream.looping) while (out.length > 1 && !out.at(-1).end) out.pop(); // 用意した文章は、きりのよいところまで
    const last = out.pop();
    return Versus.pack([...out, { ...last, end: true }]);
  }

  // ================= 1試合 =================
  class Match {
    constructor(m) {
      this.rule = m.rule; this.stream = new Shared(m.items, m.rule.looping); this.total = m.min * 60;
      this.parrot = new Parrot(); this.perch = new Perch($('#parrot')); this.jams = new Jams({ keys: () => this.world?.stats.keys || 0, giveUp: () => { openMenu(); armGiveUp(); } });
      Object.assign(this, { batch: {}, flushT: 0, talkT: 7, count: 3.6, beat: 4, kos: 0, dreaming: false, sign: null, over: false });
      $('#rivals').replaceChildren(...room.players.filter(p => p.id !== room.me).map(p => { const n = el('span', '', face(p), p.name); n.dataset.id = p.id; return n; }));
      $('#down').hidden = $('#hold').hidden = true; $('#parrot').hidden = false;
    }
    get world() { return Game.world; }
    get left() { return room?.left ?? 0; }
    end() { this.over = true; this.jams.clear(); Game.R.backdrop = null; Audio.hush(); for (const id of ['#down', '#parrot', '#hold']) $(id).hidden = true; }

    // ---- 毎フレーム（画面が裏にあるあいだは、1秒に1回ほど） ----
    tick(dt) {
      if (this.over) return;
      if (this.count > 0) {
        this.count -= dt;
        const n = Math.ceil(this.count - 0.6);
        if (n !== this.beat && n > 0) { this.beat = n; Game.banner(String(n), n === 3 ? '全員で同じ文章を打ちます。IMEはオフで' : '', 'hold tick'); Audio.sfx.count(false); }
        if (this.count <= 0.6) { this.count = 0; room.go(); Game.go(); Game.banner('スタート！', `${Math.round(this.total / 60)}分で、いちばん高いスコアを取った人の勝ち`, 'go'); Audio.sfx.count(true); }
        return;
      }
      elapsed = Math.max(1, this.total - this.left);
      if ((this.flushT += dt) > 0.25) { this.flushT = 0; for (const to in this.batch) room.send(to, { t: 'foes', list: this.batch[to].slice(0, 60) }); this.batch = {}; }
      if ((this.talkT -= dt) <= 0) { this.talkT = this.jams.wild ? 2.3 + Math.random() : 5.5 + Math.random() * 4; this.speak(); }
      const s = Math.ceil(this.left);
      if (s !== this.sec) { this.sec = s; if (s === 60) this.tell('のこり1分！ あと1分！', false); if (s <= 10 && s > 0) Audio.sfx.count(false); }
      this.jams.tick(dt, Game.R); this.perch.wild = this.jams.wild; this.perch.tick(dt);
      this.drawDown(); this.drawHold();
    }
    speak() { const r = this.parrot.say(room.players, room.me, this.jams.wild); this.perch.say(r.text, this.jams.wild ? 2.2 : 4.4); }
    // 大事な知らせ。しばらくは、ほかの話をしない
    tell(text, glee = true) { this.talkT = Math.max(this.talkT, 4.5); this.perch.say(text, 4.2, glee); }
    paint() { if (!this.over) this.jams.paint(Game.R); }
    drawDown() {
      const w = this.world, on = w.state === 'down', box = $('#down');
      if (box.hidden === on) box.hidden = !on;
      if (!on) return;
      const n = String(Math.ceil(w.down)), b = $('#down b');
      if (b.textContent !== n) { b.textContent = n; pulse(b, 'beat'); }
    }
    // アイテムを選んでいるあいだの、止まっている残り時間と、まわりの様子
    drawHold() {
      const w = this.world, box = $('#hold'), on = w.choosing && w.state === 'run';
      if (box.hidden === on) box.hidden = !on;
      if (!on) return;
      const still = w.held > 0;
      box.classList.toggle('moving', !still);
      box.style.setProperty('--k', w.holdMax ? w.held / w.holdMax : 0);
      $('#hold b').textContent = still ? `止まっている　のこり${w.held.toFixed(1)}秒` : '敵が動いている！';
      $('#hold small').textContent = `HP ${Math.ceil(w.hp)} / ${w.maxHp}　敵 ${w.enemies.length + w.inbox.length}体`;
    }

    // ---- 自分の画面で起きたこと ----
    on(type, a, b, c) {
      if (this.over || !room) return;
      const w = this.world;
      switch (type) {
        case 'send': {
          const to = Versus.pickTarget(room.players, room.me, { finish: w.specials.finish || 0 }), p = room.get(to);
          if (!p || Math.random() > Versus.foeChance(w.refKpm, p.ref)) return;
          (this.batch[to] ??= []).push([a, b ? 1 : 0]);
          Game.R.parts.push({ x: c.x, y: c.y, vx: (Math.random() - 0.5) * 200, vy: -1500, life: 0.55, t: 0, color: color(p), len: 34, w: 5 }); // 送り先の色で飛んでいく
          break;
        }
        case 'jam': this.cast(a); break;
        case 'gain': if (a.type !== 'jam' && (a.id !== 'shot' || a.lv > 1)) room.send(null, { t: 'got', name: Items.describe(a, w).name }); break;
        case 'down': {
          const by = room.get(a);
          room.send(null, { t: 'ko', by: by?.id ?? null, kos: this.kos });
          this.jams.clear(); this.dreaming = false; Audio.hush();
          $('#down p').replaceChildren(...(by ? [face(by), `${by.name}にやられた`] : ['文字化けにやられた']));
          this.tell(by ? `キミ、${by.name}にやられちゃった！` : 'キミ、やられちゃった！', false);
          break;
        }
      }
    }
    cast(id) {
      const J = JAMS[id], w = this.world, to = J.all ? null : Versus.pickTarget(room.players, room.me), p = room.get(to);
      if (!J.all && !p) { toast('いまは、届く相手がいませんでした'); return; }
      room.send(to, { t: 'jam', id, spd: w.spd, clean: w.clean });
      Audio.sfx.jam();
      this.sign = [`${J.name}！`, J.all ? '全員に仕掛けた' : `${p.name}に仕掛けた`, 'jam'];
    }
    takeSign() { const s = this.sign; this.sign = null; return s; }

    // ---- ほかの人から届いたこと ----
    event(from, m) {
      const w = this.world, p = room.get(from);
      if (this.over || !p || !w) return;
      switch (m.t) {
        case 'foes': w.incoming(from, color(p), m.list); break;
        case 'got': this.parrot.got(from, m.name); break;
        case 'ko': {
          const mine = m.by === room.me, killer = room.get(m.by);
          w.gift(Versus.koLevels(m.kos, mine));
          if (mine) { this.kos++; Audio.sfx.ko(); Game.banner(`${p.name}を倒した！`, m.kos ? `${m.kos}人倒していた相手なので、経験値が多い` : '経験値が多めに入った', 'ko'); }
          this.tell(mine ? `キミが${p.name}を倒した！ やるぅ！` : killer ? `${killer.name}が${p.name}を倒した！ みんなに経験値！` : `${p.name}がやられた！ みんなに経験値！`);
          break;
        }
        case 'jam': this.hitBy(from, p, m); break;
      }
    }
    hitBy(from, p, m) {
      const w = this.world, J = JAMS[m.id];
      if (w.state !== 'run' || J.self) return; // やられて待っているあいだは、何も届かない
      const k = m.k || (m.id === 'drunk' ? Versus.drunkPower(m.spd, w.spd) : m.id === 'dark' ? Versus.darkPower(m.clean) : 1);
      if (w.mirrors > 0) {
        w.mirrors--; Game.redraw();
        room.send(from, { t: 'jam', id: m.id, spd: m.spd, clean: m.clean, k });
        Audio.sfx.shield(); Game.R.ring(0, 0, 260, '#e9f4ff', 0.5, 12, 30);
        Game.banner('リフレクター！', `${p.name}の「${J.name}」を、そのまま返した`, 'jam');
        return;
      }
      Audio.sfx.jam();
      if (m.id === 'dream') this.dreaming = true; else this.jams.add(m.id, k);
      if (m.id === 'lies') this.talkT = 1.4;
      document.documentElement.style.setProperty('--rival', color(p));
      Game.banner(J.name, m.k ? `${p.name}に、はね返された！` : `${p.name}の妨害`, 'rival');
    }
    // 夢見がち：カードの表示を、ときどき別のカードにすりかえる。かかっていなければ null
    dream(offer) {
      if (!this.dreaming) return null;
      this.dreaming = false;
      const lies = this.world.deck(12).filter(c => !offer.some(o => o.id === c.id)), swap = offer.map(() => Math.random() < 0.6);
      swap[(Math.random() * swap.length) | 0] = true; // 1枚は必ずうそ
      return offer.map((c, i) => (swap[i] && lies.length ? lies.pop() : c));
    }
    // 部屋に伝える、いまの自分
    report() {
      const w = this.world, s = w.stats;
      room.stat({ score: s.score, hp: w.hp, max: w.maxHp, level: w.level, kos: this.kos, deaths: s.deaths, kills: s.kills, keys: s.keys, miss: s.misses, spd: w.spd, clean: w.clean, ref: w.refKpm, hide: w.specials.hide || 0, lure: w.specials.lure || 0, down: w.state === 'down' });
    }
  }

  // ================= 部屋とのやりとり =================
  const on = {
    players() {
      if (!room) return;
      if (Game.screen === 'versus') drawLobby(); else if (Game.screen === 'standing' && room.phase === 'lobby') openLobby();
      if (match) for (const n of $('#rivals').children) n.classList.toggle('out', !!room.get(n.dataset.id)?.gone);
    },
    start(m) {
      try { match?.end(); match = new Match(m); } catch (e) { console.error(e); toast('文章を受け取れませんでした'); leave(); openLobby(); return; }
      Game.play(match.stream, match);
    },
    event(from, msg) { match?.event(from, msg); },
    poll() { if (match && !match.over && !room.mine?.gone) match.report(); },
    stats() { if (Game.screen === 'standing' && room.phase === 'play') drawStanding(); },
    time() { if (!match || match.over) return; match.report(); match.end(); Game.stop(); Game.show('play'); Game.banner('終了！', '集計しています', 'hold'); },
    end(players) {
      match?.end(); Game.stop(); drawStanding(players); Game.show('standing');
      if (players.find(p => p.id === room.me)?.rank === 1) Audio.sfx.clear(); else Audio.sfx.level();
    },
    closed(why) {
      const last = room ? Versus.standings(room.players) : [], me = room?.me;
      match?.end(); match = null; room = null;
      if (!/play|count/.test(why)) toast(why === 'kicked' ? WHY.kicked : '部屋の親との接続が切れました', 5000); // 試合中なら、結果の見出しで伝える
      if (why === 'end') { $('#st-wait').hidden = true; return; }
      if (why !== 'play' && why !== 'count') { openLobby(); return; }
      Game.stop(); drawStanding(last, me); Game.show('standing');
    },
  };
  async function connect(make) {
    if (busy) return;
    const name = $('#vs-name').value.trim();
    if (!name) { toast('名前を入れてください'); $('#vs-name').focus(); return; }
    store.name = name; save();
    Audio.init();
    busy = true; $('#versus').classList.add('busy'); $('#vs-state').textContent = 'つないでいます…';
    try {
      if (!globalThis.Peer) await Dopa.Text.injectScript('lib/peer/peerjs.min.js');
      room = await make({ name, on });
      prepare();
    } catch (e) { room = null; toast(WHY[e.message] || WHY.network, 6000); if (!WHY[e.message]) console.error(e); } finally { busy = false; $('#versus').classList.remove('busy'); $('#vs-state').textContent = ''; }
    drawLobby();
  }
  // CPUだけが相手の部屋。通信はしない
  function alone() {
    if (busy) return;
    const name = $('#vs-name').value.trim();
    if (name) { store.name = name; save(); }
    Audio.init();
    room = Room.local({ name: name || 'あなた', on });
    prepare();
    for (let i = 0; i < 3; i++) room.addCpu();
    drawLobby();
    $('#vs-go').focus();
  }
  // 部屋に入ったときの用意。選んだ時間と強さは、次も使う
  function prepare() {
    room.itemNames = [...Object.values(WEAPONS), ...Object.values(PASSIVES), ...Object.values(SPECIALS)].map(x => x.name);
    if (room.host) room.setOpts({ min: VS.minutes.includes(store.vsMin) ? store.vsMin : 5, cpu: Object.hasOwn(VS.cpu, store.vsCpu) ? store.vsCpu : 'auto' });
  }
  function leave() { room?.leave(); room = null; match?.end(); match = null; }

  // ================= ロビー =================
  function openLobby() { Game.lobby(); drawLobby(); }
  const link = () => `${location.origin}${location.pathname}${Dopa.DEV ? '?debug' : ''}#room=${room.code}`;
  function drawLobby() {
    const r = room;
    $('#vs-out').hidden = !!r; $('#vs-in').hidden = !r;
    if (!r) { $('#vs-name').value ||= store.name || ''; return; }
    $('#vs-code').replaceChildren(...[...r.code].map(c => el('kbd', '', c)));
    $('#vs-invite').hidden = r.local; $('#vs-copy').hidden = location.protocol === 'file:';
    const seats = r.players.map(p => {
      const kick = r.host && p.id !== r.me ? Object.assign(el('button', 'kick', '外す'), { type: 'button', onclick: () => r.kick(p.id) }) : null;
      const li = el('li', p.id === r.me ? 'me' : '', face(p), el('b', '', p.name), el('small', '', [p.id === 'h' && !r.local ? '親' : '', p.cpu ? `CPU・${CPUS.find(c => c.name === p.name)?.note || 'ふつう'}` : '', p.id === r.me && p.name !== 'あなた' ? 'あなた' : ''].filter(Boolean).join('・')), kick);
      li.style.setProperty('--c', color(p));
      return li;
    });
    while (seats.length < RIVALS.length) seats.push(el('li', 'none', el('span', 'face none'), el('b', '', '空き')));
    $('#vs-seats').replaceChildren(...seats);
    const radio = (box, list, now, set) => $(box).replaceChildren(...list.map(([v, name, off]) => Object.assign(el('button', v === now ? 'on' : '', name), { type: 'button', disabled: !r.host || !!off, onclick: () => set(v) })));
    radio('#vs-min', VS.minutes.map(m => [m, `${m}分`]), r.opts.min, v => { store.vsMin = v; save(); r.setOpts({ min: v }); });
    $('#vs-power').hidden = !r.players.some(p => p.cpu);
    radio('#vs-skill', Object.entries(VS.cpu).map(([k, v]) => [k, v[0]]), r.opts.cpu, v => { store.vsCpu = v; save(); r.setOpts({ cpu: v }); });
    radio('#vs-text', [[false, '用意した文章'], [true, r.host ? '自分のテキスト' : '親のテキスト', r.host && !$('#text').value.trim()]], r.opts.own, v => r.setOpts({ own: v }));
    $('#vs-note').textContent = r.opts.own ? (r.local ? 'タイトル画面に入れたテキストを打ちます。' : r.host ? 'タイトル画面に入れたテキストが、部屋の全員に送られます。' : '親が選んだテキストを、全員で打ちます。') : `全員が同じ文章を、同じ順番で打ちます。${r.host && !$('#text').value.trim() ? '自分のテキストを使うときは、先にタイトル画面で入れてください。' : ''}`;
    $('#vs-go').hidden = $('#vs-cpu').hidden = !r.host;
    $('#vs-go').disabled = r.players.length < 2; $('#vs-cpu').disabled = r.players.length >= RIVALS.length;
    $('#vs-wait').textContent = !r.host ? '親がはじめるのを待っています…' : r.players.length < 2 ? r.local ? 'CPUを加えると、はじめられます' : '友だちを呼ぶか、CPUを加えると、はじめられます' : '';
  }
  async function go() {
    if (!room?.host || busy) return;
    busy = true; $('#vs-go').classList.add('busy');
    try {
      const st = room.opts.own ? await Source.prepare() : new Source.Stream(null, { punct: store.opts.punct });
      if (st && room) room.start(cut(st), { caseSensitive: store.opts.caseSensitive, looping: st.looping });
    } finally { busy = false; $('#vs-go').classList.remove('busy'); }
  }
  $('#vs-open').onclick = openLobby;
  $('#vs-host').onclick = () => connect(o => Room.open(o, Net));
  $('#vs-solo').onclick = alone;
  $('#vs-join').onsubmit = e => {
    e.preventDefault();
    const code = $('#vs-join-code').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!Net.CODE_RE.test(code)) { toast('部屋のコードは5文字です'); $('#vs-join-code').focus(); return; }
    connect(o => Room.enter(code, o, Net));
  };
  $('#vs-cpu').onclick = () => room?.addCpu();
  $('#vs-go').onclick = go;
  $('#vs-back').onclick = () => { leave(); if (/^#room=/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search); Game.quit(); };
  $('#vs-copy').onclick = async () => { try { await navigator.clipboard.writeText(link()); toast('招待リンクをコピーしました。相手に送ってください'); } catch { toast(link(), 8000); } };

  // ================= 対戦中のメニューと降参 =================
  let armed = 0;
  function openMenu() { if (!match || match.over) return; armed = 0; $('#vs-giveup').textContent = '降参する'; $('#vs-giveup').classList.remove('sure'); Game.show('menu'); $('#vs-resume').focus(); }
  function armGiveUp() { if (!match || match.over) return; armed = performance.now(); $('#vs-giveup').textContent = '本当に降参する（もう一度押すと決定）'; $('#vs-giveup').classList.add('sure'); $('#vs-giveup').focus(); }
  $('#vs-resume').onclick = () => Game.back();
  $('#vs-giveup').onclick = () => {
    if (!armed) { armGiveUp(); return; }
    if (performance.now() - armed < 350 || !room || !match || match.over) return; // 二度押しのはずみで決まらないように
    match.report(); match.end(); Game.stop(); Audio.sfx.dead();
    drawStanding(); Game.show('standing');
    room.surrender();
  };

  // ================= 結果 =================
  // players があれば最終結果、なければ降参したあとの途中経過。lost は、接続が切れたときの自分のID
  function drawStanding(players = null, lost = null) {
    const list = players || Versus.standings(room.players), me = lost || room?.me, mine = list.find(p => p.id === me), win = players && !lost && mine?.rank === 1 && !mine.gone;
    $('#standing').classList.toggle('win', !!win);
    $('#standing h2').textContent = lost ? '接続が切れた' : !players ? '降参した' : win ? '優勝！' : mine?.gone ? '試合終了' : `${mine?.rank ?? '−'}位`;
    $('#standing .sub').textContent = lost ? '切れたときの順位です' : !players ? `終わるまで あと${mmss(Math.ceil(room.left))}${room.host ? '。あなたが部屋の親なので、終わるまでこのページを閉じないでください' : ''}` : win || !list[0] ? '' : `優勝は ${list[0].name}`;
    const head = ['順位', '', '名前', 'スコア', '倒した', 'やられた', 'Lv', '打/分', '正確率'];
    $('#standing table').replaceChildren(el('tr', '', ...head.map(h => el('th', '', h))), ...list.map(p => {
      const cells = [p.gone ? (p.quit ? '降参' : '退出') : String(p.rank), face(p), p.name, fmt(p.score), `${p.kos}人`, `${p.deaths}回`, String(p.level), p.gone ? '−' : String(Math.round(p.keys / (elapsed / 60))), p.keys ? `${((p.keys / (p.keys + p.miss)) * 100).toFixed(1)}%` : '−'];
      const tr = el('tr', [p.id === me ? 'me' : '', p.gone ? 'out' : '', p.rank === 1 && !p.gone ? 'top' : ''].filter(Boolean).join(' '), ...cells.map(v => el('td', '', v)));
      tr.style.setProperty('--c', color(p));
      return tr;
    }));
    $('#st-again').hidden = !(players && !lost && room?.host); $('#st-wait').hidden = !(players && !lost && room && !room.host);
  }
  $('#st-again').onclick = () => { match = null; room.backToLobby(); openLobby(); };
  $('#st-leave').onclick = () => { leave(); Game.quit(); };

  // ================= 時計 =================
  // 部屋の時計は、画面の描きかえとは別に進める。画面が裏に回っても、親のまとめ役と自分のゲームは止まらない
  let last = performance.now();
  setInterval(() => {
    const now = performance.now(), dt = Math.min(3, (now - last) / 1000) * Dopa.debug.rate;
    last = now;
    if (document.hidden && match && !match.over) { match.tick(dt); Game.advance(dt); }
    room?.tick(dt);
  }, 100);
  addEventListener('beforeunload', e => { if (match && !match.over && !Dopa.DEV) e.preventDefault(); });
  addEventListener('pagehide', () => room?.leave());

  // 招待リンクから来たら、コードを入れておく
  const invited = location.hash.match(/room=([A-Za-z0-9]{5})/);
  if (invited) { $('#vs-join-code').value = invited[1].toUpperCase(); openLobby(); $('#vs-name').focus(); }

  Dopa.Party = { openMenu, alone, go, leave, get room() { return room; }, get match() { return match; } };
})();
