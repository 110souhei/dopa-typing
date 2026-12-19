// 対戦の部屋。だれがいるか、残り時間、得点の集計、できごとの中継を受け持つ。画面は知らない。
// 親（部屋を作った人）のページがまとめ役で、ほかの人は親とだけつながる。
(() => {
  'use strict';
  const Dopa = (globalThis.Dopa ??= {});
  const { Versus, ENEMIES, JAMS, RIVALS, VS, CPUS } = Dopa;

  const PROTOCOL = 1;       // 版の違うページどうしをつながないための番号
  const EVERY = 0.4;        // 得点などを送る間隔（秒）
  const SILENT = 10;        // 試合中にこれだけ音沙汰がなければ、抜けたとみなす（秒）。待合室では、その6倍まで待つ
  const BEAT = 3;           // 試合中でないあいだ、つながっていると知らせる間隔（秒）

  // ---- よそから届いたものは、形を確かめてから使う ----
  const num = (v, lo, hi, or = lo) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : or);
  const text = (v, n) => [...String(v ?? '').replace(/[\p{C}\s]+/gu, ' ').trim()].slice(0, n).join('');
  const NUMS = { score: [0, 1e12], hp: [0, 1e6], max: [1, 1e6], level: [1, 9999], kos: [0, 999], deaths: [0, 999], kills: [0, 1e6], keys: [0, 1e6], miss: [0, 1e6], spd: [0, 3000], clean: [0, 100], ref: [1, 3000], hide: [0, 9], lure: [0, 9] };
  const readStat = s => ({ ...Object.fromEntries(Object.entries(NUMS).map(([k, [lo, hi]]) => [k, num(s?.[k], lo, hi)])), down: !!s?.down });
  function readEvent(m) {
    switch (m?.t) {
      case 'foes': { const list = (Array.isArray(m.list) ? m.list : []).slice(0, 60).filter(x => Array.isArray(x) && Object.hasOwn(ENEMIES, x[0]) && ENEMIES[x[0]].xp).map(x => [x[0], x[1] ? 1 : 0]); return list.length ? { t: 'foes', list } : null; }
      case 'ko': return { t: 'ko', by: typeof m.by === 'string' ? m.by.slice(0, 8) : null, kos: num(m.kos, 0, 999) };
      case 'jam': return Object.hasOwn(JAMS, m.id) ? { t: 'jam', id: m.id, spd: num(m.spd, 0, 3000), clean: num(m.clean, 0, 100), k: num(m.k, 0, 1) } : null;
      case 'got': return { t: 'got', name: text(m.name, 16) };
      default: return null;
    }
  }

  class Room {
    constructor({ name, on, rng = Math.random }) {
      Object.assign(this, { on, rng, link: null, role: 'host', code: '', me: 'h', name: text(name, 10) || 'ななし', players: [], opts: { min: 5, own: false, cpu: 'auto' }, local: false, phase: 'lobby', left: 0, acc: 0, cpus: new Map(), seen: {}, quiet: 0, beat: 0, wait: 0, dead: false });
    }
    get mine() { return this.players.find(p => p.id === this.me); }
    get(id) { return this.players.find(p => p.id === id); }
    get host() { return this.role === 'host'; }

    // ---- 入口 ----
    static async open(o, net = Dopa.Net) {
      const r = new Room(o);
      r.link = await net.host({ onJoin: () => {}, onLeave: id => r.dropped(id), onMessage: (id, m) => r.fromGuest(id, m) });
      r.code = r.link.code;
      r.seat('h', r.name);
      return r;
    }
    // 通信を使わない、CPUだけが相手の部屋
    static local(o) {
      const r = new Room(o), none = () => {};
      r.local = true;
      r.link = { send: none, all: none, drop: none, close: none };
      r.seat('h', r.name);
      return r;
    }
    static async enter(code, o, net = Dopa.Net) {
      const r = new Room(o);
      r.role = 'guest';
      const early = [];
      let ok = null;
      const welcome = new Promise((res, rej) => { ok = { res, rej }; });
      r.link = await net.join(code, { onMessage: m => (r.link ? r.fromHost(m, ok) : early.push(m)), onClose: () => { ok.rej(new Error('network')); r.lost(); } });
      r.code = code;
      early.forEach(m => r.fromHost(m, ok));
      r.link.send({ t: 'hello', v: PROTOCOL, name: r.name });
      const timer = setTimeout(() => ok.rej(new Error('network')), 10000);
      try { await welcome; } catch (e) { r.dead = true; r.link.close(); throw e; } finally { clearTimeout(timer); }
      return r;
    }
    leave() { if (this.dead) return; if (this.host) this.link.all({ t: 'closed' }); this.dead = true; this.link.close(); }
    lost() { if (this.dead) return; this.dead = true; this.on.closed(this.phase); }

    // ---- 親の仕事：席 ----
    seat(id, name, cpu = false) {
      const used = new Set(this.players.map(p => p.color)), color = RIVALS.findIndex((_, i) => !used.has(i));
      if (color < 0) return null;
      const p = { id, name, color, cpu, gone: false, quit: false, ...readStat({ hp: 100, max: 100, ref: 110 }) };
      this.players.push(p);
      return p;
    }
    addCpu() {
      if (!this.host || this.phase !== 'lobby') return;
      const used = new Set(this.players.filter(p => p.cpu).map(p => p.name)), free = CPUS.filter(c => !used.has(c.name)), n = this.cpuCount = (this.cpuCount || 0) + 1;
      if (free.length && this.seat(`c${n}`, free[(this.rng() * free.length) | 0].name, true)) this.roster();
    }
    kick(id) {
      if (!this.host || id === 'h') return;
      const p = this.get(id);
      if (!p) return;
      if (!p.cpu) { this.link.send(id, { t: 'no', why: 'kicked' }); this.link.drop(id); }
      this.remove(id);
    }
    remove(id) {
      const p = this.get(id);
      delete this.seen[id];
      if (!p) return;
      if (this.phase === 'lobby') { this.players = this.players.filter(x => x !== p); this.roster(); return; }
      if (p.gone) return;
      p.gone = true; p.down = false;
      this.roster(); this.checkEnd();
    }
    dropped(id) { if (!this.dead) this.remove(id); }
    setOpts(o) { Object.assign(this.opts, o); this.roster(); }
    roster() { if (!this.host || this.dead) return; this.link.all({ t: 'roster', players: this.players, opts: this.opts, phase: this.phase }); this.on.players(); }

    // ---- 親の仕事：進行 ----
    start(items, rule) {
      if (!this.host || this.phase !== 'lobby' || this.players.length < 2) return false;
      for (const p of this.players) Object.assign(p, readStat({ hp: 100, max: 100, ref: 110 }), { gone: false, quit: false });
      this.cpus.clear();
      const [, lo, hi] = VS.cpu[this.opts.cpu];
      for (const p of this.players) if (p.cpu) {
        const c = new Versus.Cpu({ id: p.id, skill: lo + this.rng() * (hi - lo), style: CPUS.find(x => x.name === p.name), auto: this.opts.cpu === 'auto', rng: this.rng, names: this.itemNames || [] });
        c.p = Object.assign(p, c.p, { name: p.name });
        this.cpus.set(p.id, c);
      }
      const msg = { t: 'start', items, rule, min: this.opts.min, players: this.players };
      for (const id in this.seen) this.seen[id] = 0;
      this.link.all(msg);
      this.begin(msg);
      return true;
    }
    begin(m) { this.phase = 'play'; this.left = m.min * 60; this.acc = 0; this.running = false; this.on.start(m); }
    // 3、2、1 のあと、画面側が呼ぶ
    go() { this.running = true; }
    checkEnd() {
      if (!this.host || this.phase !== 'play') return;
      const on = this.players.filter(p => !p.gone);
      if (on.length < 2 || on.every(p => p.cpu)) this.timeUp();
    }
    timeUp() {
      this.phase = 'count'; this.left = 0; this.wait = 1;
      this.link.all({ t: 'time' });
      this.on.time();
    }
    backToLobby() {
      if (!this.host || this.phase !== 'end') return;
      this.phase = 'lobby'; this.cpus.clear();
      this.players = this.players.filter(p => p.cpu || !p.gone || p.quit);
      for (const p of this.players) p.gone = p.quit = false;
      this.roster();
    }

    // ---- できごと。to が null なら自分以外の全員へ ----
    send(to, msg) { if (this.dead || this.phase !== 'play') return; if (this.host) this.pass('h', to, msg); else this.link.send({ t: 'ev', to, msg }); }
    pass(from, to, msg) {
      const sender = this.get(from);
      if (!sender || sender.gone) return;
      for (const p of this.players) {
        if (p.id === from || (to && p.id !== to) || p.gone) continue;
        if (p.id === 'h') this.on.event(from, msg);
        else if (p.cpu) this.cpus.get(p.id)?.receive(from, msg);
        else this.link.send(p.id, { t: 'ev', from, msg });
      }
    }
    surrender() {
      const p = this.mine;
      if (!p || p.gone || this.phase !== 'play') return;
      p.gone = p.quit = true; p.down = false;
      if (this.host) { this.roster(); this.checkEnd(); } else this.link.send({ t: 'quit' });
    }
    stat(s) { const p = this.mine; if (p && !p.gone) Object.assign(p, readStat(s)); }

    // 相手が急に消えたとき（ブラウザが落ちた、回線が切れた）は、通信の部品が気づくまで長くかかるので、自分で見張る
    watch(dt) {
      const limit = this.phase === 'play' ? SILENT : SILENT * 6;
      if ((this.beat += dt) >= BEAT) { this.beat = 0; if (this.phase !== 'play') { if (this.host) this.link.all({ t: 'hi' }); else this.link.send({ t: 'hi' }); } }
      if (!this.host) { if ((this.quiet += dt) > limit) { this.link.close(); this.lost(); } return; }
      for (const id in this.seen) if ((this.seen[id] += dt) > limit) { this.link.drop(id); this.remove(id); }
    }
    tick(dt) {
      if (this.dead) return;
      this.watch(dt);
      if (this.dead) return;
      if (this.phase === 'count' && this.host && (this.wait -= dt) <= 0) {
        this.phase = 'end';
        const players = Versus.standings(this.players);
        this.link.all({ t: 'end', players });
        this.on.end(players);
        return;
      }
      if (this.phase !== 'play') return;
      if (this.running) this.left = Math.max(0, this.left - dt);
      if (this.host) {
        if (this.running) for (const c of this.cpus.values()) c.step(Math.min(dt, 1), this.players, (to, msg) => this.pass(c.p.id, to, msg));
        if (this.phase !== 'play') return; // いまの見張りで、相手がいなくなった
        if (this.left <= 0) { this.timeUp(); return; }
      }
      if ((this.acc += dt) < EVERY) return;
      this.acc = 0;
      this.on.poll(); // 画面側が stat() で、いまの自分を書きこむ
      if (this.host) this.link.all({ t: 'stats', left: this.left, players: this.players.map(p => ({ id: p.id, gone: p.gone, quit: p.quit, ...readStat(p) })) });
      else this.link.send({ t: 'stat', s: readStat(this.mine) }); // 降参したあとも、つながっていると知らせるために送る
      this.on.stats?.();
    }

    // ---- 届いたもの ----
    fromGuest(id, m) {
      if (this.dead || typeof m !== 'object' || !m) return;
      const p = this.get(id);
      if (id in this.seen || p) this.seen[id] = 0;
      switch (m.t) {
        case 'hello': {
          if (p) return;
          const why = m.v !== PROTOCOL ? 'version' : this.phase !== 'lobby' ? 'playing' : !this.seat(id, text(m.name, 10) || 'ななし') ? 'full' : null;
          if (why) { this.link.send(id, { t: 'no', why }); this.link.drop(id); return; }
          this.seen[id] = 0;
          this.link.send(id, { t: 'welcome', id });
          this.roster();
          break;
        }
        case 'stat': if (p && !p.gone && /play|count/.test(this.phase)) Object.assign(p, readStat(m.s)); break;
        case 'ev': { const msg = readEvent(m.msg); if (msg && this.phase === 'play') this.pass(id, typeof m.to === 'string' ? m.to : null, msg); break; }
        case 'quit': if (p && !p.gone && this.phase === 'play') { p.gone = p.quit = true; p.down = false; this.roster(); this.checkEnd(); } break;
      }
    }
    // 親から届いた参加者の一覧
    readPlayers(list) {
      return (Array.isArray(list) ? list : []).slice(0, RIVALS.length).map(p => ({ id: String(p.id).slice(0, 8), name: text(p.name, 10) || 'ななし', color: num(p.color, 0, RIVALS.length - 1) | 0, cpu: !!p.cpu, gone: !!p.gone, quit: !!p.quit, ...(p.rank ? { rank: num(p.rank, 1, 99) } : {}), ...readStat(p) }));
    }
    fromHost(m, ok) {
      if (this.dead || typeof m !== 'object' || !m) return;
      this.quiet = 0;
      switch (m.t) {
        case 'no': if (this.players.length) { this.dead = true; this.link.close(); this.on.closed('kicked'); } else ok.rej(new Error(String(m.why))); break;
        case 'closed': this.lost(); break;
        case 'welcome': this.me = String(m.id).slice(0, 8); ok.res(); break;
        case 'roster': {
          this.players = this.readPlayers(m.players);
          this.opts = { min: VS.minutes.includes(m.opts?.min) ? m.opts.min : 5, own: !!m.opts?.own, cpu: Object.hasOwn(VS.cpu, m.opts?.cpu) ? m.opts.cpu : 'auto' };
          if (m.phase === 'lobby') this.phase = 'lobby';
          this.on.players();
          break;
        }
        case 'start': this.players = this.readPlayers(m.players); this.begin({ items: m.items, rule: { caseSensitive: !!m.rule?.caseSensitive, looping: !!m.rule?.looping }, min: VS.minutes.includes(m.min) ? m.min : 5 }); break;
        case 'stats':
          if (this.phase !== 'play') return;
          this.left = num(m.left, 0, 3600);
          for (const s of Array.isArray(m.players) ? m.players : []) { const p = this.get(s.id); if (p && p.id !== this.me) Object.assign(p, readStat(s), { gone: !!s.gone, quit: !!s.quit }); }
          break;
        case 'ev': { const msg = readEvent(m.msg); if (msg && this.phase === 'play' && this.get(m.from)) this.on.event(m.from, msg); break; }
        case 'time': if (this.phase === 'play') { this.phase = 'count'; this.left = 0; this.on.time(); this.on.poll(); if (!this.mine?.gone) this.link.send({ t: 'stat', s: readStat(this.mine) }); } break;
        case 'end': this.phase = 'end'; this.players = this.readPlayers(m.players); this.on.end(this.players); break;
      }
    }
  }

  Dopa.Room = Room;
})();
