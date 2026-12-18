// 強化カードや図鑑に出す小さなアニメーション。「いま」と「取ったあと」を並べて動かす。
// 武器は本物の World と Renderer を小さな画面で動かすので、実際の効果とずれない。
(() => {
  'use strict';
  const Dopa = (globalThis.Dopa ??= {});
  const { World, Renderer, WEAPONS, PASSIVES, UI: { el } } = Dopa;
  const TAU = Math.PI * 2, FONT = '700 13px "BIZ UDPGothic","Yu Gothic UI","Hiragino Sans","Noto Sans JP",sans-serif';

  // rate: 1秒あたりの打鍵数。tough: 的の硬さ（1発の威力の何倍か）。near/far: 的を置く距離。span: 縦に見える広さ
  const SHOW = {
    shot: { rate: 6, tough: 2.2, text: true }, bolt: { rate: 11, tough: 1.6 }, laser: { rate: 15, tough: 1.4 }, orbit: { rate: 5, tough: 2.5, near: 130, far: 200, span: 390 },
    nova: { rate: 8, tough: 2.2, near: 100, far: 215, span: 430 }, missile: { rate: 8, tough: 1.8 }, snipe: { rate: 10, tough: 2.4, text: true },
    sentry: { rate: 0, tough: 3 }, frost: { rate: 0, tough: 1.5, near: 120, far: 225, span: 430 }, mine: { rate: 0, tough: 1.4, near: 150, far: 215, spd: 46, span: 430 },
  };
  const GRAY = '#b9b1c6'; // 的は目立たない色にして、攻撃のほうを見せる
  const canvas = (w, h) => { const c = el('canvas'); c.style.width = w + 'px'; c.style.height = h + 'px'; return c; };
  const seeded = n => () => { n = (n + 0x6d2b79f5) | 0; let t = Math.imul(n ^ (n >>> 15), 1 | n); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

  // ---- 本物のルールを動かす小さな戦場 ----
  class Field {
    constructor(w, h, { id, lv, evo = null, passives = {}, hpFrom, dummy = false }) {
      this.cv = canvas(w, h);
      const R = this.R = new Renderer(this.cv, { w, h, scale: h / (dummy ? 210 : SHOW[id].span || 340) }), o = this.o = SHOW[id];
      R.textK = dummy ? 1.6 : o.text ? 1.9 : 0;
      if (dummy) R.cx = w * 0.27;
      const W = this.W = new World({ practice: true, difficulty: 'normal', rng: seeded(7), emit: (...a) => { if (!/^(comboMark|gaugeFull|heal)$/.test(a[0])) R.on(a[0], W, a[1], a[2], a[3], a[4]); } });
      const def = WEAPONS[id], half = Math.min(h, w) / 2 / R.S;
      Object.assign(W, { enemies: [], weapons: { [id]: lv }, evolved: evo ? { [id]: evo } : {}, passives, main: evo || def.line, updateSpawns: () => this.refill(), dropXp() {}, hurt() {}, mineArea: [85, 175] });
      if (id !== 'shot') W.fireShot = () => {};
      W.refresh(); W.planWave();
      const s = hpFrom || W.weapon(id);
      this.hp = (s.dmg || s.dps) * o.tough;
      this.near = Math.min(o.near || 130, half * 0.8); this.far = Math.max(this.near + 30, Math.min(o.far || 220, (w / 2 / R.S) * 0.9));
      this.dummy = dummy; this.n = dummy ? 1 : w > 160 ? 11 : 7; this.born = 0; this.keys = 0; this.wait = 0;
      this.refill(true);
    }
    refill(first) {
      const W = this.W, o = this.o;
      W.gems = [];
      let k = 0;
      while (W.enemies.filter(e => !e.dead).length < this.n && k++ < 12) {
        if (this.dummy) { W.spawn('tank', 112, 14, { hp: 1e9, max: 1e9, spd: 0, r: 30, xp: 0, age: 1, color: GRAY }); continue; }
        const a = this.born++ * 2.4, d = first ? this.near + W.rng() * (this.far - this.near) : this.far;
        W.spawn('drone', Math.cos(a) * d, Math.sin(a) * d * 0.8, { hp: this.hp, max: this.hp, r: 19, spd: o.spd || 26, dmg: 0, xp: 0, age: first ? 0.3 : 0, color: GRAY });
      }
    }
    tick(dt) {
      const W = this.W, o = this.o;
      W.tempo = this.full ? 1 : 0.5; W.clean = this.full ? 50 : 25; W.spin = 0.6; W.fever = 0; W.gauge = 0;
      if (this.dummy) for (const e of W.enemies) { e.x = 112; e.y = 14; e.kx = e.ky = 0; }
      W.step(dt);
      if (o.rate && (this.wait -= dt) <= 0) {
        this.wait += 1 / o.rate; W.combo = 0;
        W.hitKey('abcdefghijklmnopqrstuvwxyz'[this.keys % 26]);
        if (++this.keys % 8 === 0) W.phraseDone(true);
      }
      this.R.draw(W, dt, { key: '' });
    }
  }

  // ---- ゲージで見せるもの（HP・経験値など）----
  class Gauge {
    constructor(w, h, kind, lv) {
      this.cv = canvas(w, h);
      const d = Math.min(globalThis.devicePixelRatio || 1, 2);
      this.cv.width = w * d; this.cv.height = h * d;
      Object.assign(this, { w, h, d, kind, lv, v: lv ? PASSIVES[kind].lv[lv - 1] : 0, t: 0 });
    }
    tick(dt) {
      const g = this.cv.getContext('2d'), { w, h, v, lv } = this, t = (this.t += dt), y = h * 0.5, x0 = 10, full = w - 20;
      g.setTransform(this.d, 0, 0, this.d, 0, 0);
      g.fillStyle = '#0b0a10'; g.fillRect(0, 0, w, h);
      g.font = FONT; g.textBaseline = 'middle';
      const bar = (ratio, color, width = full) => {
        g.fillStyle = '#332d3e'; g.beginPath(); g.roundRect(x0, y - 8, width, 16, 4); g.fill();
        g.fillStyle = color; g.beginPath(); g.roundRect(x0, y - 8, Math.max(2, width * Math.min(1, ratio)), 16, 4); g.fill();
      };
      const say = (s, color, x = w / 2, yy = y - 24, size = 13, align = 'center') => { g.font = FONT.replace('13px', size + 'px'); g.textAlign = align; g.fillStyle = color; g.fillText(s, x, yy); };
      const HP = '#4b9bff', XP = '#2fd45f', pop = k => 13 + 6 * Math.max(0, 1 - k * 5);
      if (this.kind === 'hp') { // 敵に当たって減る。長いほど耐えられる
        const max = 100 + v, hp = Math.max(0, max - Math.floor((t % 5) / 0.6) * 24), k = (t % 5) % 0.6;
        bar(hp / max, HP, full * (max / 190));
        say(`最大 ${max}`, '#f5f2ea'); say(hp ? (k < 0.3 && t % 5 > 0.6 ? '−24' : '') : 'やられた', '#ff8a6b', w / 2, y + 24);
      } else if (this.kind === 'regen') {
        const n = Math.floor((t % 6) / 0.75), k = (t % 0.75) / 0.75;
        bar((25 + n * v * 1.6) / 100, HP);
        say('文節を打ち終えるたび', '#c9c3d2', w / 2, y - 24, 12); say(v ? `+${v}` : '回復なし', v ? '#8fc2ff' : '#8f8899', w / 2, y + 26, v ? pop(k) + 4 : 13);
      } else if (this.kind === 'guard') {
        const c = t % 5, hit = Math.floor(c / 0.8), k = (c % 0.8) / 0.8, left = Math.max(0, v - hit), broken = hit > v || (hit === v && v === 0 && c > 0.5);
        for (let i = 0; i < Math.max(1, v); i++) { g.beginPath(); g.arc(w / 2 + (i - (Math.max(1, v) - 1) / 2) * 20, y, 7, 0, TAU); if (i < left) { g.fillStyle = '#9fe8ff'; g.fill(); } else { g.strokeStyle = '#59526a'; g.lineWidth = 2; g.stroke(); } }
        say(broken ? 'コンボ半減…' : hit ? 'ミスを帳消し！' : '', broken ? '#ff8a6b' : '#9fe8ff', w / 2, y + 26); say(hit && k < 0.5 ? 'ミス！' : '', '#ff8a6b', w / 2, y - 26, pop(k));
      } else { // dopa / xp：たまる速さを比べる
        const rate = (1 + v / 100) / 2.6, p = (t * rate) % 1, n = Math.floor(t * rate), dopa = this.kind === 'dopa';
        bar(p, dopa ? '#ff3d8b' : XP);
        say(dopa ? 'ドパゲージ' : '経験値', '#c9c3d2', w / 2, y - 24, 12);
        say(n && p < 0.35 ? (dopa ? `解放！ ${8 + (lv || 0)}秒` : 'レベルアップ！') : '', dopa ? '#ff9ac2' : '#7dffa0', w / 2, y + 25, pop(p));
      }
    }
  }

  // ---- 部品の組み立て ----
  let live = [];
  const view = (w, h, spec) => {
    const v = spec.gauge ? new Gauge(w, h, spec.gauge, spec.lv) : new Field(w, h, spec);
    if (spec.full) v.full = true;
    live.push(v);
    return v.cv;
  };
  // 強化の種類ごとに、違いが見えやすい場面を選ぶ
  function passiveSpec(id, lv, w) {
    const passives = lv ? { [id]: lv } : {};
    if (['hp', 'regen', 'guard', 'dopa', 'xp'].includes(id)) return { gauge: id, lv };
    if (id === 'haste') return { id: 'bolt', lv: Math.max(2, w?.weapons.bolt || 0), passives };
    if (id === 'area') return { id: 'nova', lv: 1, passives };
    return { id: 'shot', lv: 1, passives, dummy: true, full: id !== 'atk' };
  }
  const pair = (W, H, a, b, la, lb) => el('span', 'pv', el('span', '', view(W, H, a), el('small', '', la)), el('span', 'after', view(W, H, b), el('small', '', lb)));

  // カード用。c: 選択肢、w: いまの World
  function forChoice(c, w, width = 254, height = 108) {
    const half = Math.floor((width - 6) / 2);
    if (c.type === 'passive') { const old = c.lv - (c.step || 1); return pair(half, height, passiveSpec(c.id, old, w), passiveSpec(c.id, c.lv, w), old ? `いま Lv${old}` : 'いま', `取ると Lv${c.lv}`); }
    if (c.type === 'weapon') {
      const old = c.lv - (c.step || 1), hpFrom = WEAPONS[c.id].lv[c.lv - 1];
      if (!old) return el('span', 'pv', el('span', 'after', view(width, height, { id: c.id, lv: c.lv }), el('small', '', 'こう攻撃する')));
      return pair(half, height, { id: c.id, lv: old, hpFrom }, { id: c.id, lv: c.lv, hpFrom }, `いま Lv${old}`, `取ると Lv${c.lv}`);
    }
    if (c.type === 'evolve') { const hpFrom = { dmg: (WEAPONS[c.id].lv[4].dmg || WEAPONS[c.id].lv[4].dps) * 1.4 }; return pair(half, height, { id: c.id, lv: 5, hpFrom }, { id: c.id, lv: 5, evo: c.line, hpFrom }, 'いま Lv5', '進化すると'); }
    return null;
  }
  // 図鑑用。Lv1 と Lv5 を並べる
  function forDex(id, width, height = 130) {
    const half = Math.floor((width - 6) / 2);
    if (PASSIVES[id]) return pair(half, height, passiveSpec(id, 1), passiveSpec(id, 5), 'Lv1', 'Lv5');
    const hpFrom = { dmg: (WEAPONS[id].lv[2].dmg || WEAPONS[id].lv[2].dps) };
    return pair(half, height, { id, lv: 1, hpFrom }, { id, lv: 5, hpFrom }, 'Lv1', 'Lv5');
  }

  Dopa.Preview = {
    forChoice, forDex,
    clear() { live = []; },
    tick(dt) { if (live.length && !live[0].cv.isConnected) live = live.filter(v => v.cv.isConnected); for (const v of live) v.tick(Math.min(dt, 1 / 30)); },
    get count() { return live.length; },
  };
})();
