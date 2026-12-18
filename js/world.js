// ゲームのルール本体。画面も音も知らず、起きたことを emit で知らせるだけ。
// 座標は自機を (0, 0) とする。
(() => {
  'use strict';
  const Dopa = (globalThis.Dopa ??= {});
  const { WEAPONS, PASSIVES, SPECIALS, FUSE_MUL, LINES, RANK_AT, ENEMIES, WAVES, WAVE_LEN, MAX_LV } = Dopa;

  const TAU = Math.PI * 2;
  const SPAWN_R = 620;
  const CORE_R = 34;
  const GAUGE_MAX = 130;
  const TEMPO_TAU = 2.5;   // テンポが抜けていく速さ（秒）
  const FOCUS_KEYS = 50;   // 集中が最大になるノーミス打鍵数
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const strong = new WeakMap();
  const boosted = s => { // 合成した武器の数値
    if (!strong.has(s)) strong.set(s, { ...s, ...Object.fromEntries(['dmg', 'dps'].filter(k => s[k]).map(k => [k, s[k] * FUSE_MUL])) });
    return strong.get(s);
  };

  class World {
    constructor({ difficulty = 'auto', practice = false, rng = Math.random, emit = () => {} } = {}) {
      Object.assign(this, { rng, emit, practice, difficulty });
      const preset = Dopa.DIFFICULTY[difficulty] || Dopa.DIFFICULTY.auto;
      this.adaptive = !preset.kpm;
      this.refKpm = preset.kpm || 110;
      this.t = 0;
      this.wave = 0;
      this.waveT = 0;
      this.state = 'run'; // run | clear | dead
      this.endless = false;
      this.hp = this.maxHp = 100;
      this.level = 1; this.xp = 0;
      this.combo = 0; this.guard = 0; this.guardKeys = 0;
      this.gauge = 0; this.fever = 0;
      this.tempo = 0; // 0〜1。打つ速さで上がり、止まると下がる
      this.clean = 0; // ノーミスで続いている打鍵数
      this.inv = 0;
      this.weapons = { shot: 1 };
      this.passives = {};
      this.evolved = {};
      this.specials = {};   // 特別強化：{ ID: 持っている数 }。枠は使わない
      this.lineBonus = {};  // 専門誌で足した系統ポイント
      this.fused = {};      // 合成した相手：{ a: b, b: a }。2つで1枠
      this.fuseRights = 0;
      this.rerolls = Dopa.REROLLS;
      this.loopAtk = 0;
      this.counters = { bolt: 0, laser: 0, snipe: 0 };
      this.main = null; // いちばん伸ばしている系統
      this.spin = 0; this.spinA = 0;
      this.enemies = []; this.bullets = []; this.missiles = []; this.gems = []; this.drones = []; this.mines = []; this.mineT = 0; this.mineArea = [130, 320];
      this.pendingLevels = 0; this.pendingChests = 0;
      this.spawnBudget = 0; this.goldT = 35; this.swarmT = 30;
      this.boss = null;
      this.keyTimes = [];
      this.recentKills = [];
      this.sinceLoop = 0; this.sinceChest = 0;
      this.stats = { keys: 0, misses: 0, kills: 0, score: 0, maxCombo: 0, loops: 0, phrases: 0, perfect: 0, bosses: 0, fevers: 0, dmg: {} };
      this.refresh();
      this.planWave();
      // 打ちはじめた瞬間から撃つ相手がいるように、少しだけ置いておく
      for (let i = 0; i < 7; i++) {
        const a = Math.PI * (1.02 + (i / 6) * 0.96), d = 320 + rng() * 170;
        this.spawn('drone', Math.cos(a) * d, Math.sin(a) * d, { age: 0.3 });
      }
    }

    // ---- 能力値 ----
    refresh() {
      const p = k => (this.passives[k] ? Math.round(PASSIVES[k].lv[this.passives[k] - 1] * (this.fused[k] ? FUSE_MUL : 1)) : 0), pct = k => p(k) / 100;
      const sp = k => (this.specials[k] || 0) * SPECIALS[k].add;
      const pt = this.points = Object.fromEntries(Object.keys(LINES).map(k => [k, this.lineBonus[k] || 0]));
      for (const id in this.weapons) if (WEAPONS[id].line) pt[WEAPONS[id].line] += this.weapons[id] + (this.evolved[id] ? 1 : 0);
      for (const id in this.passives) if (PASSIVES[id].line) pt[PASSIVES[id].line] += this.passives[id];
      for (const k in pt) if (pt[k] > (this.main ? pt[this.main] : 0)) this.main = k;
      const rk = this.ranks = Object.fromEntries(Object.keys(LINES).map(k => [k, RANK_AT.filter(n => pt[k] >= n).length]));
      this.maxHp = 100 + p('hp') + sp('cover');
      this.s = {
        atk: 1 + pct('atk') + sp('color') / 100 + this.loopAtk,
        tempoAtk: pct('tempo'),
        focusAtk: pct('zone'),
        crit: 0.05 + pct('crit') + (rk.exact >= 2 ? 0.15 : 0),
        critMul: rk.exact >= 3 ? 4 : 2.5,
        shots: rk.speed >= 2 ? 1 : 0,
        armor: rk.defend >= 2 ? 0.7 : 1,
        area: 1 + pct('area'),
        haste: (1 + pct('haste')) * (rk.speed >= 3 ? 0.75 : 1),
        xp: 1 + pct('xp') + sp('study') / 100,
        gauge: 1 + pct('dopa'),
        feverLen: 8 + (this.passives.dopa || 0) + sp('night'),
        regen: p('regen'),
        guard: p('guard'),
        boss: 1 + sp('redpen') / 100,
        choices: 3 + sp('wide'),
        lucky: Dopa.LUCKY + sp('bold') / 100,
      };
    }
    weapon(id) {
      const w = WEAPONS[id], evo = this.evolved[id], s = evo ? (w.evos ? w.evos[evo].stat : w.evo) : w.lv[(this.weapons[id] || 0) - 1];
      return s && this.fused[id] ? boosted(s) : s;
    }
    every(id) { return Math.max(3, Math.round(this.weapon(id).every * this.s.haste)); }
    get focus() { return Math.min(1, this.clean / FOCUS_KEYS); }
    // ランクIV：その系統らしく打てているあいだだけ目覚める
    get awake() {
      const r = this.ranks;
      return (r.speed >= 4 && this.tempo >= 0.7) || (r.exact >= 4 && this.clean >= FOCUS_KEYS) || (r.defend >= 4 && this.hp >= this.maxHp / 2);
    }
    // 系統の武器にかかる倍率。打鍵弾は、いちばん伸ばしている系統と同じ扱い
    lineMul(line) {
      if (!line) return 1;
      const rank = 1 + 0.25 * this.ranks[line];
      return rank * (line === 'speed' ? 0.7 + 0.6 * this.tempo : line === 'exact' ? 0.8 + 0.5 * this.focus : 1);
    }
    get comboMult() { return 1 + Math.min(this.combo, 300) / 150; }
    get base() { return (this.s.atk + this.s.tempoAtk * this.tempo + this.s.focusAtk * this.focus) * (this.fever > 0 ? 2 : 1) * (this.awake ? 1.5 : 1); }
    get power() { return this.base * this.comboMult; }
    // 打鍵に直結しない武器はコンボの影響を半分だけ受ける
    get autoPower() { return this.base * (1 + (this.comboMult - 1) * 0.5); }
    get xpNeed() { return Math.round(3 + this.level * 3 + 0.75 * Math.pow(this.level, 1.85)); }
    get kpm() {
      const span = Math.min(15, this.t);
      const n = this.keyTimes.filter(t => t > this.t - 15).length;
      return span < 2 ? 0 : (n / span) * 60;
    }
    get gaugeRatio() { return this.gauge / GAUGE_MAX; }
    get bossIn() { return this.boss ? 0 : Math.max(0, WAVE_LEN - this.waveT); }

    // ---- 打鍵 ----
    hitKey(ch) {
      const st = this.stats;
      st.keys++; this.combo++; this.clean++; this.sinceLoop++; this.sinceChest++;
      this.tempo = Math.min(1, this.tempo + (0.75 * 60) / this.refKpm / TEMPO_TAU);
      this.keyTimes.push(this.t);
      if (this.keyTimes.length > 600) this.keyTimes.splice(0, 200);
      if (this.combo > st.maxCombo) st.maxCombo = this.combo;
      st.score += Math.round(5 * this.comboMult);
      if (this.s.guard > this.guard && ++this.guardKeys >= 40) { this.guardKeys = 0; this.guard++; this.emit('guardUp'); }
      if (this.fever <= 0 && this.gauge < GAUGE_MAX) {
        this.gauge = Math.min(GAUGE_MAX, this.gauge + this.s.gauge);
        if (this.gauge >= GAUGE_MAX) this.emit('gaugeFull');
      }
      this.spin = Math.min(1, this.spin + 0.1);
      this.fireShot(ch);
      if (this.weapons.bolt && ++this.counters.bolt >= this.every('bolt')) { this.counters.bolt = 0; this.fireBolt(); }
      if (this.weapons.laser && ++this.counters.laser >= this.every('laser')) { this.counters.laser = 0; this.fireLaser(); }
      if (this.weapons.snipe && ++this.counters.snipe >= this.weapon('snipe').every) { this.counters.snipe = 0; this.fireSnipe(); }
      if (this.combo % 50 === 0) this.emit('comboMark', this.combo);
    }
    miss() {
      this.stats.misses++;
      if (this.guard > 0) { this.guard--; this.emit('guard'); return false; }
      const before = this.combo;
      this.combo = this.combo >> 1;
      this.clean = Math.min(this.clean, FOCUS_KEYS) >> 1; this.counters.snipe = 0;
      if (this.gauge < GAUGE_MAX) this.gauge = Math.max(0, this.gauge - 2);
      this.emit('miss', before);
      return true;
    }
    phraseDone(perfect) {
      this.stats.phrases++;
      if (perfect) this.stats.perfect++;
      if (this.s.regen) this.heal(this.s.regen, true);
      if (this.weapons.nova) this.fireNova(perfect);
      if (this.weapons.missile) this.fireMissiles(perfect);
      const b = this.boss;
      if (b && b.shield > 0) {
        b.shield = Math.max(0, b.shield - (perfect ? 2 : 1) - (this.specials.redpen || 0));
        if (b.shield === 0) { b.stun = 4.5; this.emit('bossBreak', b); } else this.emit('shieldHit', b);
      }
      this.emit('phrase', perfect);
    }
    // テキストを最後まで打った。短いテキストで稼げないよう打鍵数に応じた量にする
    loopDone() {
      const k = Math.min(1, this.sinceLoop / 250);
      this.stats.loops++;
      if (this.sinceLoop < 30) return 0;
      this.sinceLoop = 0;
      this.loopAtk += 0.05 * k;
      this.refresh();
      this.stats.score += Math.round(2000 * k);
      this.heal(Math.round(this.maxHp * 0.2 * k));
      for (const e of [...this.enemies]) if (!e.dead) this.damage(e, 90 * k * this.power, 'loop');
      if (this.sinceChest >= Math.max(350, this.refKpm * 2)) { this.sinceChest = 0; this.pendingChests++; }
      this.emit('loop', k);
      return k;
    }
    get burstReady() { return this.gauge >= GAUGE_MAX && this.fever <= 0; }
    burst() {
      if (!this.burstReady) return false;
      this.gauge = 0;
      this.fever = this.s.feverLen;
      this.stats.fevers++;
      this.emit('fever');
      for (const e of [...this.enemies]) {
        if (e.dead) continue;
        this.push(e, 130);
        this.damage(e, 45 * this.power, 'fever');
      }
      return true;
    }

    // ---- 攻撃 ----
    targets(n, skipPending = true) {
      const list = [];
      for (const e of this.enemies) {
        if (e.dead || e.age < 0.25 || (skipPending && e.pend >= e.hp && !e.boss)) continue;
        let d = Math.hypot(e.x, e.y) - e.r;
        if (e.kind === 'gold') d -= 190;
        if (e.boss) d += e.shield > 0 ? 160 : -40;
        if (e === this.target) d -= 30;
        list.push([d, e]);
      }
      list.sort((a, b) => a[0] - b[0]);
      return list.slice(0, n).map(x => x[1]);
    }
    fireShot(ch) {
      const w = this.weapon('shot');
      const n = w.n + this.s.shots + (this.fever > 0 ? 2 : 0), mul = this.power * this.lineMul(this.main);
      let ts = this.targets(n);
      if (!ts.length) ts = this.targets(1, false);
      this.target = ts[0] || null;
      for (let i = 0; i < n; i++) {
        const e = ts.length ? ts[i % ts.length] : null;
        const a = e ? Math.atan2(e.y, e.x) : -Math.PI / 2 + (this.rng() - 0.5) * 2;
        const crit = this.rng() < this.s.crit + (w.crit || 0);
        const dmg = w.dmg * mul * (crit ? this.s.critMul : 1) * (i >= ts.length && i > 0 ? 0.6 : 1);
        if (e) e.pend += dmg;
        const off = ts.length > 1 ? 0 : (i - (n - 1) / 2) * 0.12;
        this.bullets.push({ x: Math.cos(a) * 30, y: Math.sin(a) * 30, a: a + off, spd: 1250, e, dmg, crit, pierce: w.pierce, ch, life: 0.9, hits: null, r: w.size || 10, push: w.push || 0, src: 'shot', main: i === 0 });
      }
      this.emit('shoot', this.target);
    }
    fireBolt() {
      const w = this.weapon('bolt');
      const pts = [[0, 0]], hit = new Set();
      let cur = this.targets(1, false)[0];
      if (!cur) return;
      for (let i = 0; i < w.chain && cur; i++) {
        hit.add(cur); pts.push([cur.x, cur.y]);
        const from = cur;
        cur = null;
        let bd = 230 * this.s.area;
        for (const e of this.enemies) {
          if (e.dead || hit.has(e)) continue;
          const d = Math.hypot(e.x - from.x, e.y - from.y);
          if (d < bd) { bd = d; cur = e; }
        }
      }
      this.emit('bolt', pts);
      for (const e of hit) this.damage(e, w.dmg * this.power * this.lineMul('speed'), 'bolt');
    }
    fireLaser() {
      const w = this.weapon('laser');
      const t = this.targets(1, false)[0];
      const base = t ? Math.atan2(t.y, t.x) : this.rng() * TAU;
      const width = w.w * this.s.area, angles = [];
      for (let i = 0; i < w.n; i++) angles.push(base + (i * TAU) / w.n);
      this.emit('laser', angles, width);
      for (const e of [...this.enemies]) {
        if (e.dead) continue;
        for (const a of angles) {
          const along = e.x * Math.cos(a) + e.y * Math.sin(a);
          const side = Math.abs(-e.x * Math.sin(a) + e.y * Math.cos(a));
          if (along > 0 && side < width / 2 + e.r) { this.damage(e, w.dmg * this.power * this.lineMul('speed'), 'laser'); break; }
        }
      }
    }
    // 正確さの武器の一撃。クリティカルが乗る
    strike(e, dmg, src, sure = false) {
      const crit = sure || this.rng() < this.s.crit;
      this.damage(e, dmg * (crit ? this.s.critMul : 1), src, crit);
    }
    fireNova(perfect) {
      const w = this.weapon('nova'), r = w.r * this.s.area, dmg = w.dmg * this.power * this.lineMul('exact') * (perfect ? 1.3 : 0.65);
      this.emit('nova', r, !!this.evolved.nova);
      for (const e of [...this.enemies]) {
        if (e.dead || Math.hypot(e.x, e.y) - e.r > r) continue;
        this.push(e, 42);
        this.strike(e, dmg, 'nova');
      }
    }
    fireMissiles(perfect) {
      const w = this.weapon('missile'), dmg = w.dmg * this.power * this.lineMul('exact') * (perfect ? 1.3 : 0.65);
      const ts = this.targets(w.n, false);
      for (let i = 0; i < w.n; i++) {
        const a = -Math.PI / 2 + (i - (w.n - 1) / 2) * (2.4 / w.n);
        this.missiles.push({ x: 0, y: 0, a, spd: 180, e: ts.length ? ts[i % ts.length] : null, dmg, r: w.r * this.s.area, life: 2.4, t: 0 });
      }
    }
    fireSnipe() {
      const w = this.weapon('snipe');
      const worth = e => e.hp * (e.boss && e.shield > 0 ? 0.15 : 1);
      const ts = this.enemies.filter(e => !e.dead && e.age > 0.25 && e.kind !== 'shot').sort((a, b) => worth(b) - worth(a)).slice(0, w.n);
      if (!ts.length) return;
      this.emit('snipe', ts.map(e => [e.x, e.y, e.r]), !!this.evolved.snipe);
      for (const e of ts) this.strike(e, w.dmg * this.power * this.lineMul('exact'), 'snipe', true);
    }
    updateMines(dt) {
      const w = this.weapon('mine');
      if (this.mines.length < w.n && (this.mineT -= dt) <= 0) {
        this.mineT = w.cd;
        const a = this.rng() * TAU, d = this.mineArea[0] + this.rng() * (this.mineArea[1] - this.mineArea[0]);
        this.mines.push({ x: Math.cos(a) * d, y: Math.sin(a) * d, t: 0, rot: (this.rng() - 0.5) * 0.7 });
      }
      let blown = false;
      for (const m of this.mines) {
        m.t += dt;
        if (m.t < 0.25 || !this.enemies.some(e => !e.dead && e.kind !== 'shot' && Math.hypot(e.x - m.x, e.y - m.y) < e.r + 15)) continue;
        m.gone = blown = true;
        const r = w.r * this.s.area, dmg = w.dmg * this.autoPower * this.lineMul('defend');
        this.emit('boom', m.x, m.y, r, 'mine');
        for (const e of [...this.enemies]) if (!e.dead && Math.hypot(e.x - m.x, e.y - m.y) < r + e.r) { this.push(e, 22); this.damage(e, dmg, 'mine'); }
      }
      if (blown) this.mines = this.mines.filter(m => !m.gone);
    }
    push(e, d) {
      if (e.boss) d *= 0.12;
      if (e.kind === 'tank') d *= 0.45;
      const l = Math.hypot(e.x, e.y) || 1;
      e.kx += (e.x / l) * d * 6; e.ky += (e.y / l) * d * 6;
    }
    damage(e, amount, src, crit = false) {
      if (e.dead) return;
      if (e.boss) amount *= this.s.boss * (e.shield > 0 ? 0.15 : e.stun > 0 ? 1.5 : 1);
      this.stats.dmg[src] = (this.stats.dmg[src] || 0) + Math.min(amount, e.hp);
      e.hp -= amount;
      e.flash = 0.09;
      this.emit('hit', e, amount, crit, src);
      if (e.hp <= 0) this.kill(e);
      else if (e.final && e.stage < 2 && e.hp < e.max * (0.7 - 0.35 * e.stage)) {
        e.stage++;
        e.shield = e.shieldMax = 6 + e.stage * 2;
        e.stun = 0;
        this.emit('bossShield', e);
      }
    }
    kill(e) {
      e.dead = true;
      if (e.kind === 'shot') { this.emit('pop', e); return; }
      const st = this.stats;
      st.kills++;
      st.score += Math.round((8 + e.max0 * 0.4) * this.comboMult);
      this.recentKills = this.recentKills.filter(t => t > this.t - 0.6);
      this.recentKills.push(this.t);
      this.emit('kill', e, this.recentKills.length);
      if (e.xp) this.dropXp(e.x, e.y, e.xp);
      if (!e.boss && this.rng() < 0.013) this.gems.push({ x: e.x, y: e.y, v: 0, heal: 14, t: 0, spd: 0 });
      if (e.kind === 'splitter') {
        for (let i = 0; i < 3; i++) {
          const a = this.rng() * TAU, m = this.spawn('mini', e.x + Math.cos(a) * 14, e.y + Math.sin(a) * 14);
          m.age = 0.2; m.kx = Math.cos(a) * 190; m.ky = Math.sin(a) * 190;
        }
      }
      if (e.kind === 'gold') {
        st.score += 1500;
        this.gauge = Math.min(GAUGE_MAX, this.gauge + 45);
        this.scatterXp(e, 12, 70, 1 + this.level * 0.12);
        this.emit('gold', e);
      }
      if (e.boss) this.bossKilled(e);
    }
    bossKilled(e) {
      this.stats.bosses++;
      this.stats.score += 5000 * (this.wave + 1);
      this.boss = null;
      for (const o of this.enemies) if (o.kind === 'shot' && !o.dead) { o.dead = true; this.emit('pop', o); }
      this.scatterXp(e, 22, 150, 1 + this.wave * 0.9);
      this.emit('bossDown', e);
      if (e.final && !this.endless) { this.state = 'clear'; this.emit('clear'); return; }
      this.pendingChests++;
      this.sinceChest = 0;
      this.wave++; this.waveT = 0; this.planWave();
      this.heal(15);
      this.emit('wave', this.wave);
    }
    scatterXp(e, n, spread, v) {
      for (let i = 0; i < n; i++) this.dropXp(e.x + (this.rng() - 0.5) * spread, e.y + (this.rng() - 0.5) * spread, v);
    }
    dropXp(x, y, v) {
      if (this.gems.length > 220) { this.gainXp(v); return; }
      this.gems.push({ x, y, v, t: 0, spd: 0 });
    }
    gainXp(v) {
      // 速い人は敵が多く出るぶん経験値も集まる。強化の回数が増えすぎないようにならす
      this.xp += v * this.s.xp * (this.fever > 0 ? 1.5 : 1) * Math.pow(Math.min(1, 180 / this.refKpm), 0.75);
      while (this.xp >= this.xpNeed) {
        this.xp -= this.xpNeed;
        this.level++;
        this.pendingLevels++;
        this.emit('levelReady');
      }
    }
    heal(n, quiet) {
      const before = this.hp;
      this.hp = Math.min(this.maxHp, this.hp + n);
      if (this.hp > before) this.emit('heal', this.hp - before, quiet);
    }
    hurt(n) {
      if (this.inv > 0 || this.state !== 'run') return;
      this.inv = 0.45;
      n = Math.round(n * this.s.armor);
      if (!this.practice) this.hp -= n;
      this.emit('hurt', n);
      if (this.ranks.defend >= 3 && this.hp > 0) {
        const r = 210 * this.s.area, dmg = 70 * this.autoPower * this.lineMul('defend');
        this.emit('counter', r);
        for (const e of [...this.enemies]) if (!e.dead && Math.hypot(e.x, e.y) - e.r < r) { this.push(e, 95); this.damage(e, dmg, 'counter'); }
      }
      if (this.hp > 0) return;
      if (this.specials.revive) return this.revive();
      this.hp = 0; this.state = 'dead'; this.emit('dead');
    }
    revive() {
      this.specials.revive--;
      this.hp = Math.round(this.maxHp / 2);
      this.inv = 2.5;
      this.emit('revive', this.specials.revive);
      for (const e of [...this.enemies]) if (!e.dead) { this.push(e, 170); this.damage(e, 90 * this.power, 'revive'); }
    }

    // ---- 敵 ----
    // 敵の強さの進み具合（分）。なめらかではなく、ボスを倒すたびに一段上がる
    get pace() { return 0.3 * (this.t / 60) + 0.7 * (WAVE_LEN / 60) * (this.wave + 0.35 * Math.min(1, this.waveT / WAVE_LEN)); }
    get hpScale() {
      const m = this.pace, r = this.refKpm / 180;
      return (1 + 0.8 * m + 0.95 * m * m) * Math.pow(r, r > 1 ? 1.8 : 1.42); // 速い人ほど強化も早く集まるので、上側は急にする
    }
    get spawnRate() {
      const m = this.pace;
      return (20 + 9 * m + 1.3 * m * m) * Math.pow(this.refKpm / 180, 1.12);
    }
    // 波の性格と、波の中の押し引き（静かな時間とラッシュ）を決める
    planWave() {
      const last = WAVES.length - 1, i = this.wave;
      this.feels ??= [...Dopa.FEELS].map(f => [this.rng(), f]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
      this.feel = i === 0 ? Dopa.FIRST_FEEL : i === last ? Dopa.LAST_FEEL : this.feels[(i - 1) % this.feels.length];
      const a = 19 + this.rng() * 9, b = a + 9 + this.rng() * 5, c = 47 + this.rng() * 6, d = c + 9 + this.rng() * 4;
      this.tides = [[0, 'flow', 0.8], [a, 'rush', 2], [b, 'calm', 0.35], [b + 7, 'flow', 1], [c, 'rush', 2.2], [d, 'calm', 0.4]];
      this.tide = this.tides[0];
    }
    spawn(kind, x, y, over = {}) {
      const k = ENEMIES[kind];
      if (x === undefined) {
        // 打鍵パネルのある真下からは少なめに出す
        let a = this.rng() * TAU;
        if (Math.sin(a) > 0.55 && this.rng() < 0.65) a = -a;
        x = Math.cos(a) * SPAWN_R; y = Math.sin(a) * SPAWN_R;
      }
      // 同じ敵でも個体差がある：小さくて速い、ふつう、大きくて硬い（経験値も多い）
      const roll = k.xp && kind !== 'mini' ? this.rng() : 0.5;
      const v = roll < 0.18 ? { r: 0.8, hp: 0.55, spd: 1.2, dmg: 0.8, xp: 1 } : roll > 0.95 && this.t > 30 ? { r: 1.45, hp: 3.2, spd: 0.8, dmg: 1.5, xp: 4, big: true } : { r: 1, hp: 1, spd: 1, dmg: 1, xp: 1 };
      const hp = kind === 'shot' ? 1 : k.hp * this.hpScale * v.hp * (k.xp ? this.feel.tough : 1);
      const e = {
        kind, x, y, hp, max: hp, max0: k.hp * v.hp, r: Math.round(k.r * v.r), big: !!v.big, spd: k.spd * v.spd * (0.9 + this.rng() * 0.2), dmg: Math.round(k.dmg * v.dmg), xp: k.xp * v.xp, color: k.color,
        glyph: k.glyphs[(this.rng() * k.glyphs.length) | 0] || '', age: 0, flash: 0, slow: 0, pend: 0, kx: 0, ky: 0, stun: 0,
        seed: this.rng() * 100, cd: 1 + this.rng() * 2, orbCd: 0, dot: 0, frail: !!k.frail, dead: false, ...over,
      };
      this.enemies.push(e);
      return e;
    }
    spawnBoss() {
      const idx = this.wave, def = WAVES[Math.min(idx, WAVES.length - 1)].boss;
      const dir = this.rng() < 0.5 ? 1 : -1, a = -0.35;
      const mult = [0.9, 2, 3.6, 5.6, 8, 15][idx] ?? 12 + (idx - 5) * 6;
      const hp = 1000 * mult * Math.pow(this.refKpm / 180, 2.25);
      const shield = def.final ? 6 : 4;
      this.boss = this.spawn('boss', dir * Math.cos(a) * SPAWN_R, Math.sin(a) * SPAWN_R, {
        hp, max: hp, boss: true, final: !!def.final, stage: 0, name: def.name, glyph: def.glyph, color: def.color,
        r: def.final ? 74 : 56, shield, shieldMax: shield, cd: 3.5, life: 0, dir,
      });
      this.emit('boss', this.boss);
    }
    updateSpawns(dt) {
      if (!this.boss) {
        this.waveT += dt;
        if (this.waveT >= WAVE_LEN) this.spawnBoss();
      }
      const now = this.tides.findLast(x => this.waveT >= x[0]);
      if (now !== this.tide) { this.tide = now; if (!this.boss) this.emit('tide', now[1]); }
      const intro = clamp(0.6 + this.t / 90, 0.6, 1);
      this.spawnBudget += dt * this.spawnRate * intro * (this.boss ? 0.55 : this.tide[2]) * this.feel.count;
      this.spawnBudget = Math.min(60, this.spawnBudget);
      const mix = WAVES[Math.min(this.wave, WAVES.length - 1)].mix;
      const total = Object.values(mix).reduce((a, b) => a + b, 0);
      while (this.spawnBudget > 0 && this.enemies.length < 230) {
        let r = this.rng() * total, kind = 'drone';
        for (const k in mix) { r -= mix[k]; if (r <= 0) { kind = k; break; } }
        this.spawnBudget -= ENEMIES[kind].hp;
        this.spawn(kind);
      }

      this.swarmT -= dt;
      if (this.swarmT <= 0 && !this.boss) { // 一方向からの群れ
        this.swarmT = 24 - Math.min(10, this.t / 45);
        const a = Math.PI + this.rng() * Math.PI, n = Math.round((4 + this.t / 35) * clamp(this.refKpm / 180, 0.6, 2));
        for (let i = 0; i < n; i++) {
          const b = a + (this.rng() - 0.5) * 0.5, d = SPAWN_R + this.rng() * 120;
          this.spawn('swift', Math.cos(b) * d, Math.sin(b) * d);
        }
        this.emit('swarm', a);
      }
      this.goldT -= dt;
      if (this.goldT <= 0) {
        this.goldT = 48 + this.rng() * 15;
        const a = Math.PI * (1.1 + this.rng() * 0.8);
        this.spawn('gold', Math.cos(a) * 340, Math.sin(a) * 340, { life: 13 });
        this.emit('goldSpawn');
      }
    }
    moveEnemy(e, dt) {
      const d = Math.hypot(e.x, e.y) || 1, ux = -e.x / d, uy = -e.y / d;
      let spd = e.spd * (1 - e.slow), vx = ux, vy = uy;
      if (e.stun > 0) { e.stun -= dt; spd = 0; }
      switch (e.kind) {
        case 'weaver': {
          const s = Math.sin(e.age * 3 + e.seed) * 1.1;
          vx -= uy * s; vy += ux * s;
          break;
        }
        case 'shooter':
          if (d < 305) { vx = -uy * 0.6; vy = ux * 0.6; }
          if (d < 345 && (e.cd -= dt) <= 0) { e.cd = 3.4; this.shootAt(e, 1); }
          break;
        case 'gold': {
          const inout = d > 320 ? 0.4 : -0.4;
          vx = -uy + ux * inout; vy = ux + uy * inout;
          if ((e.life -= dt) <= 0) { e.dead = true; this.emit('goldGone', e); }
          break;
        }
        case 'boss': {
          e.life += dt;
          if (e.life <= 70) { // 左右どちらかに陣取る。長引くと突っ込んでくる
            const tx = e.dir * (e.final ? 300 : 270) - e.x, ty = -70 + Math.sin(e.life * 0.7) * 60 - e.y, l = Math.hypot(tx, ty) || 1;
            const ease = Math.min(1, l / 40);
            vx = (tx / l) * ease; vy = (ty / l) * ease;
            if (l > 160) spd *= 2.2;
          }
          if (e.stun <= 0 && (e.cd -= dt) <= 0) this.bossAct(e);
          break;
        }
      }
      e.x += (vx * spd + e.kx) * dt; e.y += (vy * spd + e.ky) * dt;
      const f = Math.exp(-7 * dt);
      e.kx *= f; e.ky *= f;
    }
    shootAt(e, n) {
      const d = Math.hypot(e.x, e.y) || 1, ux = e.x / d, uy = e.y / d;
      for (let i = 0; i < n; i++) {
        const o = (i - (n - 1) / 2) * 26;
        this.spawn('shot', ux * (d - e.r) - uy * o, uy * (d - e.r) + ux * o, { age: 0.2 });
      }
      this.emit('enemyShot', e);
    }
    bossAct(e) {
      const k = Math.min(this.wave, 6);
      if (this.rng() < 0.55) this.shootAt(e, 3 + Math.floor(k / 2));
      else {
        const kind = k < 2 ? 'mini' : k < 4 ? 'swift' : 'weaver';
        for (let i = 0; i < 4 + Math.floor(k / 2); i++) {
          const a = this.rng() * TAU;
          const m = this.spawn(kind, e.x + Math.cos(a) * e.r, e.y + Math.sin(a) * e.r);
          m.kx = Math.cos(a) * 260; m.ky = Math.sin(a) * 260;
        }
        this.emit('summon', e);
      }
      e.cd = (e.final ? 2.5 : 3.4) - 0.3 * e.stage;
    }

    // ---- 毎フレーム ----
    step(dt) {
      if (this.state !== 'run') return;
      this.t += dt;
      if (this.adaptive && this.t > 6) {
        const now = this.kpm;
        if (now > 20) this.refKpm += (clamp(now * 0.95, 50, 900) - this.refKpm) * Math.min(1, dt / 14);
      }
      if (this.inv > 0) this.inv -= dt;
      this.tempo *= Math.exp(-dt / TEMPO_TAU);
      if (this.fever > 0 && (this.fever -= dt) <= 0) { this.fever = 0; this.emit('feverEnd'); }
      this.updateSpawns(dt);
      this.updateEnemies(dt);
      if (this.state !== 'run') return;
      this.separate();
      this.updateBullets(dt);
      this.updateMissiles(dt);
      if (this.weapons.orbit) this.updateOrbit(dt);
      if (this.weapons.sentry) this.updateSentry(dt);
      if (this.weapons.mine) this.updateMines(dt);
      this.updateGems(dt);
      this.enemies = this.enemies.filter(e => !e.dead);
      this.bullets = this.bullets.filter(b => b.life > 0);
      this.missiles = this.missiles.filter(m => m.life > 0);
      if (this.target?.dead) this.target = this.targets(1)[0] || null;
    }
    updateEnemies(dt) {
      const frost = this.weapons.frost ? this.weapon('frost') : null;
      const fr = frost ? frost.r * this.s.area : 0;
      for (const e of [...this.enemies]) {
        if (e.dead) continue;
        e.age += dt;
        if (e.flash > 0) e.flash -= dt;
        if (e.orbCd > 0) e.orbCd -= dt;
        e.slow = 0;
        if (frost && Math.hypot(e.x, e.y) - e.r < fr) {
          e.slow = e.boss ? frost.slow * 0.4 : frost.slow;
          e.dot += dt;
          if (e.dot > 0.25) {
            e.dot = 0;
            this.damage(e, frost.dps * 0.25 * this.autoPower * this.lineMul('defend'), 'frost');
            if (this.state !== 'run') return;
            if (e.dead) continue;
          }
        }
        this.moveEnemy(e, dt);
        const d = Math.hypot(e.x, e.y) || 1;
        if (e.kind === 'gold' || e.dead || d >= e.r + CORE_R) continue;
        this.hurt(e.dmg);
        if (this.state !== 'run') return;
        if (e.frail) { e.dead = true; this.emit('pop', e); continue; }
        const kick = e.boss ? 520 : e.kind === 'tank' ? 420 : 560;
        e.kx = (e.x / d) * kick; e.ky = (e.y / d) * kick;
      }
    }
    separate() {
      const es = this.enemies;
      for (let i = 0; i < es.length; i++) {
        const a = es[i];
        if (a.dead || a.kind === 'shot') continue;
        for (let j = i + 1; j < es.length; j++) {
          const b = es[j];
          if (b.dead || b.kind === 'shot') continue;
          const dx = b.x - a.x, dy = b.y - a.y, min = (a.r + b.r) * 0.85;
          if (dx > min || dx < -min || dy > min || dy < -min) continue;
          const d = Math.hypot(dx, dy) || 0.01;
          if (d >= min) continue;
          const p = ((min - d) / d) * 0.25, wa = b.r / (a.r + b.r), wb = 1 - wa;
          a.x -= dx * p * wa; a.y -= dy * p * wa; b.x += dx * p * wb; b.y += dy * p * wb;
        }
      }
    }
    updateBullets(dt) {
      for (const b of this.bullets) {
        b.life -= dt;
        if (b.e && !b.e.dead) b.a = Math.atan2(b.e.y - b.y, b.e.x - b.x);
        const px = b.x, py = b.y;
        b.x += Math.cos(b.a) * b.spd * dt; b.y += Math.sin(b.a) * b.spd * dt;
        const vx = b.x - px, vy = b.y - py, l2 = vx * vx + vy * vy || 1;
        for (const e of [...this.enemies]) {
          if (e.dead || b.hits?.has(e)) continue;
          // 速い弾がすり抜けないよう、動いた線分との距離で当てる
          const u = clamp(((e.x - px) * vx + (e.y - py) * vy) / l2, 0, 1);
          const dx = e.x - (px + vx * u), dy = e.y - (py + vy * u), rr = e.r + b.r;
          if (dx * dx + dy * dy > rr * rr) continue;
          if (e === b.e) { e.pend = Math.max(0, e.pend - b.dmg); b.e = null; }
          const k = e.boss ? 4 : 55;
          e.kx += Math.cos(b.a) * k; e.ky += Math.sin(b.a) * k;
          if (b.push) this.push(e, b.push / 6);
          this.damage(e, b.dmg, b.src, b.crit);
          if (b.pierce-- <= 0) { b.life = 0; break; }
          (b.hits ??= new Set()).add(e);
        }
        if (b.life <= 0 && b.e) b.e.pend = Math.max(0, b.e.pend - b.dmg);
      }
    }
    updateMissiles(dt) {
      for (const m of this.missiles) {
        m.life -= dt; m.t += dt;
        if (!m.e || m.e.dead) m.e = this.targets(1, false)[0] || null;
        m.spd = Math.min(760, m.spd + 900 * dt);
        if (m.e && m.t > 0.12) {
          const want = Math.atan2(m.e.y - m.y, m.e.x - m.x);
          const da = Math.atan2(Math.sin(want - m.a), Math.cos(want - m.a));
          m.a += clamp(da, -9 * dt, 9 * dt);
        }
        m.x += Math.cos(m.a) * m.spd * dt; m.y += Math.sin(m.a) * m.spd * dt;
        if (m.life > 0 && !(m.e && Math.hypot(m.e.x - m.x, m.e.y - m.y) < m.e.r + 12)) continue;
        m.life = 0;
        this.emit('boom', m.x, m.y, m.r);
        for (const e of [...this.enemies]) if (!e.dead && Math.hypot(e.x - m.x, e.y - m.y) < m.r + e.r) this.strike(e, m.dmg, 'missile');
      }
    }
    orbitBlades() {
      const w = this.weapon('orbit'), out = [], r = w.r * this.s.area;
      for (let i = 0; i < w.n; i++) {
        const outer = this.evolved.orbit && i % 2;
        const a = (outer ? -1.3 : 1) * this.spinA + (i * TAU) / w.n, rr = outer ? r * 1.6 : r;
        out.push([Math.cos(a) * rr, Math.sin(a) * rr, a, i]);
      }
      return out;
    }
    updateOrbit(dt) {
      this.spin = Math.max(0, this.spin - dt * 0.45);
      this.spinA += dt * (1.6 + this.spin * 3.4);
      const w = this.weapon('orbit'), blades = this.orbitBlades();
      for (const e of [...this.enemies]) {
        if (e.dead || e.orbCd > 0) continue;
        if (!blades.some(([x, y]) => Math.hypot(e.x - x, e.y - y) < e.r + 17)) continue;
        e.orbCd = 0.32;
        this.push(e, 14);
        this.damage(e, w.dmg * this.power * this.lineMul('speed'), 'orbit');
      }
    }
    updateSentry(dt) {
      const w = this.weapon('sentry');
      while (this.drones.length < w.n) this.drones.push({ cd: this.rng() * 0.4, x: 0, y: 0 });
      this.drones.forEach((d, i) => {
        const a = this.t * 0.8 + (i * TAU) / this.drones.length;
        d.x = Math.cos(a) * 62; d.y = Math.sin(a) * 62;
        if ((d.cd -= dt) > 0) return;
        const ts = this.targets(6);
        if (!ts.length) return;
        d.cd = w.cd;
        const e = ts[(this.rng() * ts.length) | 0], dmg = w.dmg * this.autoPower * this.lineMul('defend');
        e.pend += dmg;
        this.bullets.push({ x: d.x, y: d.y, a: Math.atan2(e.y - d.y, e.x - d.x), spd: 900, e, dmg, crit: false, pierce: 0, ch: '', life: 0.9, hits: null, r: 7, src: 'sentry' });
        this.emit('droneShot');
      });
    }
    updateGems(dt) {
      let got = 0;
      for (const g of this.gems) {
        g.t += dt;
        if (g.t < 0.4) continue;
        g.spd = Math.min(1100, g.spd + 1500 * dt);
        const d = Math.hypot(g.x, g.y) || 1;
        if (d < g.spd * dt + 26) {
          g.got = true; got++;
          if (g.heal) this.heal(g.heal); else this.gainXp(g.v);
        } else { g.x -= (g.x / d) * g.spd * dt; g.y -= (g.y / d) * g.spd * dt; }
      }
      if (got) { this.gems = this.gems.filter(g => !g.got); this.emit('gem', got); }
    }

    // ---- レベルアップと宝箱 ----
    canEvolve(id) {
      if (this.weapons[id] < MAX_LV || this.evolved[id]) return false;
      return id === 'shot' ? !!this.main && this.ranks[this.main] >= 2 : (this.passives[WEAPONS[id].pair] || 0) > 0;
    }
    evolutions() { return Object.keys(this.weapons).filter(id => this.canEvolve(id)).map(id => ({ type: 'evolve', id, lv: MAX_LV + 1, line: WEAPONS[id].line || this.main, w: 1 })); }
    // 合成した2つは1枠と数える
    slotsUsed(owned) { const ids = Object.keys(owned); return ids.length - ids.filter(id => this.fused[id]).length / 2; }
    pool() {
      const out = [];
      const wFull = this.slotsUsed(this.weapons) >= Dopa.WEAPON_SLOTS, pFull = this.slotsUsed(this.passives) >= Dopa.PASSIVE_SLOTS;
      const bias = line => (line && line === this.main ? 1.2 : 1); // 伸ばしている系統は出やすい
      for (const id in WEAPONS) {
        const lv = this.weapons[id] || 0, line = WEAPONS[id].line;
        if (lv ? lv < MAX_LV : !wFull) out.push({ type: 'weapon', id, lv: lv + 1, line, w: (lv ? 1.25 : 1) * bias(line) });
      }
      for (const id in PASSIVES) {
        const lv = this.passives[id] || 0, line = PASSIVES[id].line;
        const helps = Object.keys(this.weapons).some(w => WEAPONS[w].pair === id); // 進化につながる強化は出やすく
        if (lv ? lv < MAX_LV : !pFull) out.push({ type: 'passive', id, lv: lv + 1, line, w: (lv ? 0.75 : 0.7) * (helps && !lv ? 1.9 : 1) * bias(line) });
      }
      return out;
    }
    pick(pool, n) {
      const out = [];
      while (out.length < n && pool.length) {
        let r = this.rng() * pool.reduce((a, p) => a + p.w, 0), i = 0;
        while (i < pool.length - 1 && (r -= pool[i].w) > 0) i++;
        out.push(pool.splice(i, 1)[0]);
      }
      return out;
    }
    // ときどき、一度に2段階上がる
    lucky(c) {
      if ((c.type === 'weapon' || c.type === 'passive') && c.lv > 1 && c.lv < MAX_LV && this.rng() < this.s.lucky) { c.lv++; c.step = 2; }
      return c;
    }
    choices(n = this.s.choices) {
      const pool = this.pool();
      // 最初の1回は各系統の武器を1つずつ見せて、方針を決めてもらう
      const out = this.main ? this.evolutions().slice(0, n) : Object.keys(LINES).map(k => this.pick(pool.filter(c => c.type === 'weapon' && c.line === k), 1)[0]);
      // 伸ばしている系統は、残っているかぎり必ず1枚は混ぜる
      if (this.main && out.length < n) out.push(...this.pick(pool.filter(c => c.line === this.main), 1));
      const taken = new Set(out.map(c => c.id));
      out.push(...this.pick(pool.filter(c => !taken.has(c.id)), n - out.length));
      for (let i = out.length - 1; i > 0; i--) { const j = (this.rng() * (i + 1)) | 0; [out[i], out[j]] = [out[j], out[i]]; }
      out.forEach(c => this.lucky(c));
      if (out.length < n) out.push({ type: 'heal', id: 'heal' });
      if (out.length < n) out.push({ type: 'gauge', id: 'gauge' });
      if (out.length < n) out.push({ type: 'score', id: 'score' });
      return out;
    }
    apply(c) {
      const before = this.ranks, n = c.step || 1, sp = this.specials;
      switch (c.type) {
        case 'weapon': this.weapons[c.id] = Math.min(MAX_LV, (this.weapons[c.id] || 0) + n); break;
        case 'evolve': this.evolved[c.id] = c.line; this.emit('evolve', c.id); break;
        case 'passive':
          this.passives[c.id] = Math.min(MAX_LV, (this.passives[c.id] || 0) + n);
          if (c.id === 'hp') { this.refresh(); this.heal(30); }
          if (c.id === 'guard') this.guard += n;
          break;
        case 'special':
          sp[c.id] = (sp[c.id] || 0) + 1;
          if (c.id === 'fuse') this.fuseRights++;
          if (c.id === 'redraw') this.rerolls += SPECIALS.redraw.add;
          if (c.id === 'major') { const k = c.line || this.main; this.lineBonus[k] = (this.lineBonus[k] || 0) + SPECIALS.major.add; }
          if (c.id === 'cover') { this.refresh(); this.heal(this.maxHp); }
          if (c.id === 'night') this.gauge = GAUGE_MAX;
          break;
        case 'heal': this.heal(40); break;
        case 'gauge': this.gauge = GAUGE_MAX; break;
        case 'score': this.stats.score += 3000; break;
      }
      this.refresh();
      this.emit('gain', c);
      for (const k in LINES) if (this.ranks[k] > before[k]) this.emit('rank', k, this.ranks[k]);
    }
    // 宝箱：特別強化を3つ見せて、1つ（大当たりなら2つ）選んでもらう。選んだものは apply() に渡す
    openChest() {
      this.pendingChests = Math.max(0, this.pendingChests - 1);
      const offer = this.pick(this.specialPool(), 3);
      for (const id of ['heal', 'gauge', 'score']) if (offer.length < 3) offer.push({ type: id, id });
      return { offer, picks: this.rng() < Dopa.JACKPOT ? 2 : 1 };
    }
    specialPool() {
      // いま合成できる組の数。使い道のない許可証は出さない
      const pairs = [this.weapons, this.passives].reduce((a, o) => a + (this.fusable(o).length >> 1), 0);
      return Object.keys(SPECIALS).filter(id => {
        if (id === 'fuse' && pairs <= this.fuseRights) return false;
        return (id !== 'major' || this.main) && (this.specials[id] || 0) < SPECIALS[id].max;
      }).map(id => ({ type: 'special', id, lv: (this.specials[id] || 0) + 1, line: id === 'major' ? this.main : null, w: SPECIALS[id].w, ...(id === 'major' ? { step: SPECIALS.major.add } : {}) }));
    }
    // ---- 合成：攻撃どうし、ステータスどうしの2つを1枠にまとめる ----
    fusable(owned) { return Object.keys(owned).filter(id => !this.fused[id]); }
    get canFuse() { return this.fuseRights > 0 && [this.weapons, this.passives].some(o => this.fusable(o).length >= 2); }
    fuse(a, b) {
      const owned = [this.weapons, this.passives].find(o => o[a] && o[b]);
      if (!this.fuseRights || a === b || !owned || this.fused[a] || this.fused[b]) return false;
      this.fuseRights--;
      this.fused[a] = b; this.fused[b] = a;
      this.refresh();
      this.emit('fuse', a, b);
      return true;
    }
    continueEndless() {
      this.endless = true;
      this.state = 'run';
      this.wave++; this.waveT = 0; this.planWave();
      this.pendingChests++;
      this.hp = Math.max(this.hp, this.maxHp * 0.6);
    }
  }

  Dopa.World = World;
  Dopa.CORE_R = CORE_R;
})();
