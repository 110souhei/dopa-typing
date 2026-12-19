// 対戦のルール計算。画面も通信も知らない。
(() => {
  'use strict';
  const Dopa = (globalThis.Dopa ??= {});
  const { JAMS, VS, CPUS } = Dopa;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  // いま敵や妨害が届く相手（降参・切断した人と、やられて待っている人は除く）
  const alive = (players, me) => players.filter(p => !p.gone && !p.down && p.id !== me);

  // 相手を1人くじで決める。隠密・かかってこいやと、自分のとどめで当たりやすさが変わる
  function pickTarget(players, me, { finish = 0 } = {}, rng = Math.random) {
    const list = alive(players, me).map(p => [p.id, Math.pow(1.8, p.lure - p.hide) * (1 + 2.5 * finish * Math.max(0, 0.6 - p.hp / p.max) / 0.6)]);
    let r = rng() * list.reduce((n, x) => n + x[1], 0);
    for (const [id, w] of list) if ((r -= w) < 0) return id;
    return list.at(-1)?.[0] ?? null;
  }

  // 倒した敵が相手に届く確率。速い人ほどたくさん倒すので、遅い相手には少なめに届ける
  const sane = v => (v > 0 && Number.isFinite(v) ? v : 110);
  const foeChance = (from, to) => Math.min(1, Math.pow(sane(to) / sane(from), 0.85));
  // だれかが倒されたときの経験値（レベルいくつ分か）。たくさん倒してきた人ほど多く落とす
  const koLevels = (kos, killer) => (killer ? 0.9 : 0.45) * Math.min(3, 1 + 0.25 * kos);
  // 妨害の強さ（0〜1）。酩酊は速さの差、暗闇はかけた人の正確さで決まる
  const drunkPower = (mine, theirs) => clamp(0.75 + ((mine + 30) / (theirs + 30) - 1) * 0.5, 0.55, 1);
  const darkPower = clean => clamp(0.6 + (0.4 * clean) / 100, 0.6, 1);
  // 妨害の強さ（0〜1）。from はかけた人の { spd, clean }、spd は受ける人の打/分
  const jamPower = (id, from, spd) => (id === 'drunk' ? drunkPower(from.spd, spd) : id === 'dark' ? darkPower(from.clean) : 1);

  // 順位をつけて並べる。同点は同じ順位（1, 1, 3）。降参・切断した人は下へ
  function standings(players) {
    const list = [...players].sort((a, b) => a.gone - b.gone || b.score - a.score).map(p => ({ ...p }));
    list.forEach((p, i) => { const up = list[i - 1]; p.rank = up && up.gone === p.gone && up.score === p.score ? up.rank : i + 1; });
    return list;
  }

  // ---- 全員で同じ文章を打つための、文節の送り方 ----
  function pack(items) {
    return items.map(({ phrase, ascii, first, end }) => [(ascii ? 1 : 0) | (first ? 2 : 0) | (end ? 4 : 0), phrase.units.map(u => (!u.kanji && u.s === u.r ? u.s : [u.s, u.r, u.kanji ? 1 : 0]))]);
  }
  function unpack(list) {
    const bad = () => { throw new Error('bad text'); };
    if (!Array.isArray(list) || !list.length || list.length > 5000) bad();
    return list.map((item, i) => {
      if (!Array.isArray(item) || !Array.isArray(item[1])) bad();
      let r = '';
      const units = item[1].map(x => {
        const [s, read, kanji] = Array.isArray(x) ? x : [x, x, 0];
        if (typeof s !== 'string' || typeof read !== 'string') bad();
        const from = r.length;
        r += read;
        return { s, r: read, kanji: !!kanji, from, to: r.length };
      });
      if (!r) bad();
      return { phrase: { r, units }, ascii: !!(item[0] & 1), first: !!(item[0] & 2), end: !!(item[0] & 4), at: i / list.length };
    });
  }

  // CPU。本物の画面は持たず、強さだけをまねる。skill は腕前（-0.55〜1.6）、style は性格（CPUS の1つ）
  class Cpu {
    constructor({ id, skill = 0.5, style = CPUS[0], auto = false, rng = Math.random, names = [] }) {
      Object.assign(this, { skill, style, auto, lead: 0.6 + rng() * 0.48, rng, names, t: 0, daze: 0, foes: 4, from: {}, downT: 0, kill: 0, next: 8 + rng() * 5, seed: rng() * 9 });
      this.p = { id, name: '', cpu: true, gone: false, down: false, score: 0, hp: 100, max: 100, level: 1, kos: 0, deaths: 0, kills: 0, keys: 0, miss: 0, spd: 0, clean: 50, ref: (90 + skill * 220) * style.pace, hide: style.hide, lure: 0 };
    }
    receive(from, msg) {
      if (msg.t === 'foes' && !this.p.down) {
        const n = Math.min(msg.list.length, 60 - Math.floor(this.foes));
        if (n > 0) { this.foes += n; this.from[from] = (this.from[from] || 0) + n; }
      }
      if (msg.t === 'jam') this.daze = Math.min(20, Math.max(0, this.daze) + Math.min(10, JAMS[msg.id]?.sec || 8)); // 妨害を受けると、しばらく手が鈍る
      if (msg.t === 'ko' && from !== this.p.id) {
        if (msg.by === this.p.id) this.p.kos++;
        if (!this.p.down) this.next -= koLevels(msg.kos, msg.by === this.p.id) * this.gap;
      }
    }
    get gap() { return 5 + this.p.level * 0.55; } // 次のレベルまでの秒数
    // おまかせ：人のスコアの lead 倍を目標に、腕前と打つ速さを少しずつ合わせる。lead はCPUごとに違うので、順位は散らばる
    chase(dt, players) {
      const men = players.filter(x => !x.cpu && !x.gone);
      if (!men.length) return;
      const mean = k => men.reduce((n, x) => n + x[k], 0) / men.length, goal = mean('score') * this.lead, p = this.p;
      this.skill = clamp(this.skill + clamp(((goal - p.score) / (goal + 1500)) * 4, -1, 1) * dt * 0.07, -0.55, 1.6);
      p.ref += (mean('ref') * (0.75 + this.skill * 0.35) * this.style.pace - p.ref) * Math.min(1, dt * 0.1);
    }
    step(dt, players, send) {
      const { p, rng, style } = this;
      if (this.auto) this.chase(dt, players);
      if (p.down) { if ((this.downT -= dt) <= 0) { p.down = false; p.hp = p.max; this.foes = 3; } return; }
      this.t += dt; this.daze -= dt;
      p.spd += (p.ref * (this.daze > 0 ? VS.daze[0] : 1) * (0.9 + 0.2 * Math.sin(this.t * 0.7 + this.seed)) - p.spd) * Math.min(1, dt * 0.8);
      p.clean = clamp(p.clean + dt * 4, 0, 100);
      if (rng() < dt * 0.12 * style.miss) { p.clean /= 2; p.miss++; }
      p.keys += (p.spd / 60) * dt;
      p.score += (p.spd / 60) * dt * (6 + this.skill * 6);
      // 敵がわいて、倒して、倒したぶんを相手へ送る
      this.foes = Math.min(60, this.foes + dt * (0.45 + this.t / 260) * (0.7 + this.skill));
      const sent = {};
      for (this.kill += dt * (0.8 + this.skill * 1.3) * style.kill * (1 + p.level * 0.045) * (this.daze > 0 ? VS.daze[1] : 1); this.kill >= 1; this.kill--) {
        if (this.foes < 1) continue;
        const mine = Object.keys(this.from).filter(id => this.from[id] > 0), borrowed = mine.reduce((n, id) => n + this.from[id], 0);
        const guest = rng() < borrowed / this.foes;
        this.foes--; p.kills++;
        p.score += 20 + p.level * 3;
        if (guest) { this.from[mine[(rng() * mine.length) | 0]]--; continue; }
        const to = pickTarget(players, p.id, {}, rng), you = players.find(x => x.id === to);
        if (you && rng() < foeChance(p.ref, you.ref)) (sent[to] ??= []).push([['drone', 'drone', 'swift', 'weaver', 'splitter', 'tank'][Math.min(5, (rng() * (2 + this.t / 30)) | 0)], 0]);
      }
      for (const to in sent) send(to, { t: 'foes', list: sent[to] });
      if ((this.next -= dt) <= 0) {
        p.level++; this.next = this.gap * (0.7 + rng() * 0.6);
        if (rng() < style.jam * Math.min(1, 3 / Math.max(1, players.length - 1))) {
          const ids = Object.keys(JAMS).filter(id => !JAMS[id].self), id = ids[(rng() * ids.length) | 0];
          send(JAMS[id].all ? null : pickTarget(players, p.id, {}, rng), { t: 'jam', id, spd: p.spd, clean: p.clean });
        }
        if (this.names.length) send(null, { t: 'got', name: this.names[(rng() * this.names.length) | 0] });
      }
      const crowd = this.foes - 10;
      p.hp = Math.min(p.max, p.hp - dt * (crowd > 0 ? (crowd * (1.6 - this.skill * 0.7)) / style.tough : -1.5));
      if (p.hp > 0) return;
      const by = Object.keys(this.from).filter(id => this.from[id] > 0).sort((a, b) => this.from[b] - this.from[a])[0] ?? null;
      p.hp = 0; p.down = true; p.deaths++; this.downT = VS.down; this.foes = 0; this.from = {};
      send(null, { t: 'ko', by, kos: p.kos });
    }
  }

  Dopa.Versus = { alive, pickTarget, foeChance, koLevels, drunkPower, darkPower, jamPower, standings, pack, unpack, Cpu };
})();
