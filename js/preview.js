// 強化カードや図鑑に出す小さなアニメーション。「いま」と「取ったあと」を並べて動かす。
// 武器は本物の World と Renderer を小さな画面で動かすので、実際の効果とずれない。
(() => {
  'use strict';
  const Dopa = (globalThis.Dopa ??= {});
  const { World, Renderer, WEAPONS, PASSIVES, SPECIALS, LINES, RANK_AT, RANK_NAME, UI: { el } } = Dopa;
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
    constructor(w, h, { id, lv, evo = null, passives = {}, specials = {}, hpFrom, dummy = false }) {
      this.cv = canvas(w, h);
      const R = this.R = new Renderer(this.cv, { w, h, scale: dummy ? Math.min(h / 210, w / 240) : h / (SHOW[id].span || 340) }), o = this.o = SHOW[id];
      R.textK = dummy ? 1.6 : o.text ? 1.9 : 0;
      if (dummy) R.cx = w * 0.27;
      const W = this.W = new World({ practice: true, difficulty: 'normal', rng: seeded(7), emit: (...a) => { if (!/^(comboMark|gaugeFull|heal)$/.test(a[0])) R.on(a[0], W, a[1], a[2], a[3], a[4]); } });
      const def = WEAPONS[id], half = Math.min(h, w) / 2 / R.S;
      Object.assign(W, { enemies: [], weapons: { [id]: lv }, evolved: evo ? { [id]: evo } : {}, passives, specials, main: evo || def.line, updateSpawns: () => this.refill(), dropXp() {}, hurt() {}, mineArea: [85, 175] });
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
      const HP = '#2fd45f', XP = '#4b9bff', pop = k => 13 + 6 * Math.max(0, 1 - k * 5);
      if (this.kind === 'hp') { // 敵に当たって減る。長いほど耐えられる
        const max = 100 + v, hp = Math.max(0, max - Math.floor((t % 5) / 0.6) * 24), k = (t % 5) % 0.6;
        bar(hp / max, HP, full * (max / 190));
        say(`最大 ${max}`, '#f5f2ea'); say(hp ? (k < 0.3 && t % 5 > 0.6 ? '−24' : '') : 'やられた', '#ff8a6b', w / 2, y + 24);
      } else if (this.kind === 'regen') {
        const n = Math.floor((t % 6) / 0.75), k = (t % 0.75) / 0.75;
        bar((25 + n * v * 1.6) / 100, HP);
        say(w < 118 ? '文節ごとに' : '文節を打ち終えるたび', '#c9c3d2', w / 2, y - 24, 12); say(v ? `+${v}` : '回復なし', v ? '#7dffa0' : '#8f8899', w / 2, y + 26, v ? pop(k) + 4 : 13);
      } else if (this.kind === 'guard') {
        const c = t % 5, hit = Math.floor(c / 0.8), k = (c % 0.8) / 0.8, left = Math.max(0, v - hit), broken = hit > v || (hit === v && v === 0 && c > 0.5);
        for (let i = 0; i < Math.max(1, v); i++) { g.beginPath(); g.arc(w / 2 + (i - (Math.max(1, v) - 1) / 2) * 20, y, 7, 0, TAU); if (i < left) { g.fillStyle = '#9fe8ff'; g.fill(); } else { g.strokeStyle = '#59526a'; g.lineWidth = 2; g.stroke(); } }
        say(broken ? 'コンボ半減…' : hit ? 'ミスを帳消し！' : '', broken ? '#ff8a6b' : '#9fe8ff', w / 2, y + 26); say(hit && k < 0.5 ? 'ミス！' : '', '#ff8a6b', w / 2, y - 26, pop(k));
      } else { // dopa / xp：たまる速さを比べる
        const rate = (1 + v / 100) / 2.6, p = (t * rate) % 1, n = Math.floor(t * rate), dopa = this.kind === 'dopa';
        bar(p, dopa ? '#ff3d8b' : XP);
        say(dopa ? 'ドパゲージ' : '経験値', '#c9c3d2', w / 2, y - 24, 12);
        say(n && p < 0.35 ? (dopa ? `解放！ ${8 + (lv || 0)}秒` : 'レベルアップ！') : '', dopa ? '#ff9ac2' : '#9cc8ff', w / 2, y + 25, pop(p));
      }
    }
  }

  // ---- 特別強化：何が変わるかを絵で見せる ----
  // n: 取ったあとの数。w: いまの World（図鑑ではなし）
  class Scene {
    constructor(w, h, id, n, world) {
      this.cv = canvas(w, h);
      const d = Math.min(globalThis.devicePixelRatio || 1, 2), s = SPECIALS[id];
      this.cv.width = w * d; this.cv.height = h * d;
      const k = id === 'major' && world?.main ? world.main : 'exact';
      Object.assign(this, { w, h, d, id, t: 0, was: s.from + s.add * (n - 1), now: s.from + s.add * n, stock: world ? world.rerolls : 3, hp: world ? world.maxHp : 100, fever: world ? world.s.feverLen : 8, line: k, pt: world ? world.points[k] : 5 });
    }
    tick(dt) {
      const g = this.cv.getContext('2d'), { w, h, id, was, now } = this, t = (this.t += dt), cx = w / 2, cy = h / 2, GOLD = '#ffd84a', TXT = '#f5f2ea', SUB = '#c9c3d2';
      const ease = k => { k = Math.max(0, Math.min(1, k)); return k * k * (3 - 2 * k); }, pop = k => 1 + 0.35 * Math.max(0, 1 - Math.abs(k) * 5);
      g.setTransform(this.d, 0, 0, this.d, 0, 0);
      g.fillStyle = '#0b0a10'; g.fillRect(0, 0, w, h);
      g.textBaseline = 'middle';
      const say = (s, x, y, color = TXT, size = 13, align = 'center') => { g.font = FONT.replace('13px', size + 'px'); g.textAlign = align; g.fillStyle = color; g.fillText(s, x, y); };
      const box = (x, y, bw, bh, fill, line, r = 6, dash) => { g.beginPath(); g.roundRect(x - bw / 2, y - bh / 2, bw, bh, r); if (fill) { g.fillStyle = fill; g.fill(); } if (line) { g.strokeStyle = line; g.lineWidth = 2.5; g.setLineDash(dash ? [5, 4] : []); g.stroke(); g.setLineDash([]); } };
      const bar = (x, y, bw, ratio, color, bh = 15) => { g.fillStyle = '#332d3e'; g.beginPath(); g.roundRect(x, y - bh / 2, bw, bh, 4); g.fill(); g.fillStyle = color; g.beginPath(); g.roundRect(x, y - bh / 2, Math.max(2, bw * Math.max(0, Math.min(1, ratio))), bh, 4); g.fill(); };
      // 上段に「いま」、下段に「取ると」を並べる
      const rows = fn => [['いま', was, 0.3], ['取ると', now, 0.72]].forEach(([name, v, y], i) => { say(name, 10, h * y, i ? GOLD : SUB, 12, 'left'); fn(58, h * y, w - 70, v, i); });
      switch (id) {
        case 'fuse': {
          const c = t % 3.8, k = ease((c - 0.6) / 0.5), a = cx - 34, b = cx + 34, done = c > 1.1, y = cy - 10;
          box(b, y, 40, 40, null, '#59526a', 7, true);
          if (!done) { box(a, y, 40, 40, '#ff9a2e'); say('雷', a, y, '#0b0a10', 22); const x = b + (a - b) * k; box(x, y, 40, 40, '#ff5fa2'); say('改', x, y, '#0b0a10', 22); say('2枠', cx, h - 18, SUB); } else {
            const z = 40 * pop(c - 1.1);
            g.save(); g.beginPath(); g.roundRect(a - z / 2, y - z / 2, z, z, 7); g.clip(); g.fillStyle = '#ff9a2e'; g.fillRect(a - z / 2, y - z / 2, z / 2, z); g.fillStyle = '#ff5fa2'; g.fillRect(a, y - z / 2, z / 2, z); g.restore();
            box(a, y, z + 4, z + 4, null, GOLD, 8); say('雷', a - z / 4, y, '#0b0a10', 16); say('改', a + z / 4, y, '#0b0a10', 16);
            say('効果1.5倍', a, h - 18, GOLD, 13); if (c > 1.7) say('空いた', b + 4, h - 18, '#7dffa0', 13);
          }
          break;
        }
        case 'study': rows((x, y, bw, v, i) => { const r = t % 12 * (1 + v / 100) * 0.42; bar(x, y, bw - 42, r % 1, '#4b9bff'); say(`Lv${1 + Math.floor(r)}`, x + bw, y, r % 1 < 0.2 && r > 1 ? '#9cc8ff' : TXT, 14 * (r > 1 ? pop(r % 1) : 1), 'right'); }); break;
        case 'wide': {
          const c = t % 2.8, sz = Math.min(36, (w - 20) / now - 8);
          for (let i = 0; i < now; i++) { const extra = i === was, x = cx + (i - (now - 1) / 2) * (sz + 8), k = extra ? ease((c - 0.5) / 0.25) : 1; if (!k) continue; const y = cy - 10 - (1 - k) * 40; box(x, y, sz, 48, extra ? '#453804' : '#1e1a26', extra ? GOLD : '#8f8899'); say(String(i + 1), x, y, extra ? GOLD : TXT, 15); }
          say(`${was}枚から選ぶ → ${now}枚から選ぶ`, cx, h - 15, SUB, 12);
          break;
        }
        case 'redraw': {
          const total = this.stock + SPECIALS.redraw.add, n = Math.floor(t / 1.1), k = Math.min(1, (t % 1.1) / 0.3), set = '弾雷線活改句朱校消付';
          for (let i = 0; i < 3; i++) { const x = cx + (i - 1) * 44; g.save(); g.translate(x, cy - 10); g.scale(Math.max(0.08, Math.abs(Math.cos(Math.PI * k))), 1); box(0, 0, 36, 46, '#1e1a26', '#8f8899'); say(set[((k < 0.5 ? n - 1 : n) * 3 + i + 30) % 10], 0, 0, TXT, 18); g.restore(); }
          say(`引き直し 残り${total - (n % (total + 1))}`, cx, h - 15, GOLD, 13);
          break;
        }
        case 'revive': {
          const c = t % 4.2, up = c > 2, hp = up ? 0.5 * ease((c - 2) / 0.3) : Math.max(0, 0.6 - Math.floor(c / 0.45) * 0.2);
          if (up && c < 2.9) { g.globalAlpha = 1 - (c - 2) / 0.9; g.strokeStyle = GOLD; g.lineWidth = 6; g.beginPath(); g.arc(cx, cy, (c - 2) * 150, 0, TAU); g.stroke(); g.globalAlpha = 1; }
          bar(24, cy, w - 48, hp, '#2fd45f', 18);
          say(up ? '復活！' : hp > 0.01 ? 'HP' : 'やられた…', cx, cy - 28, up ? GOLD : hp > 0.01 ? SUB : '#ff8a6b', up ? 15 * pop(c - 2) : 13); if (up) say('HP半分から再開', cx, cy + 28, SUB, 12);
          break;
        }
        case 'bold': rows((x, y, bw, v) => { const gap = bw / 10, lit = Math.round(v / 10), c = Math.floor((t % 3) / 0.16); for (let i = 0; i < 10; i++) { const on = (i * 7 + 3) % 10 < lit && i <= c; box(x + gap * (i + 0.5), y, gap - 4, 20, i > c ? '#1e1a26' : on ? GOLD : '#4a4359', null, 4); if (on) say('2', x + gap * (i + 0.5), y, '#0b0a10', 12); } }); say('金色が2段階アップ', cx + 20, cy + 1, SUB, 11); break;
        case 'major': {
          const L = LINES[this.line], add = SPECIALS.major.add, c = t % 3, pt = Math.min(21, this.pt + add * ease((c - 0.5) / 0.5)), rank = p => RANK_AT.filter(n => p >= n - 0.01).length, x0 = 16, bw = w - 32, r = rank(pt), up = r > rank(this.pt);
          say(L.name, x0, cy - 26, L.color, 15, 'left'); say(r ? `ランク${RANK_NAME[r]}` : 'ランクなし', w - x0, cy - 26, up ? GOLD : TXT, up ? 15 : 13, 'right');
          bar(x0, cy, bw, pt / 21, L.color, 18); g.fillStyle = '#0b0a10'; for (const n of RANK_AT.slice(0, 3)) g.fillRect(x0 + (bw * n) / 21 - 1, cy - 9, 2, 18);
          say(`+${add}ポイント`, cx, cy + 28, c > 0.5 ? GOLD : SUB, 14);
          break;
        }
        case 'cover': { const a = this.hp, b = this.hp + SPECIALS.cover.add; rows((x, y, bw, v, i) => { const max = i ? b : a, full = (bw - 34) * (max / b); bar(x, y, full, i ? 0.4 + 0.6 * ease(((t % 2.6) - 0.5) / 0.4) : 0.4, '#2fd45f'); say(String(max), x + full + 6, y, i ? GOLD : TXT, 13, 'left'); }); break; }
        case 'night': { const add = SPECIALS.night.add, long = this.fever + add, c = (t * 4) % (long + 4); rows((x, y, bw, v, i) => { const len = i ? long : this.fever, left = Math.max(0, len - c); bar(x, y, (bw - 40) * (len / long), left / len, '#ff3d8b'); say(left ? `${Math.ceil(left)}秒` : '終わり', x + bw, y, left ? TXT : '#8f8899', 13, 'right'); }); break; }
        case 'redpen': {
          const step = 0.9, c = t % 4.2, hits = Math.floor(c / step);
          [[w * 0.27, 'いま', 2 + was / 50], [w * 0.73, '取ると', 2 + now / 50]].forEach(([x, name, cut], i) => {
            const left = Math.max(0, 6 - hits * cut), y = cy + 8;
            say(name, x, 12, i ? GOLD : SUB, 12);
            g.beginPath(); for (let k = 0; k < 10; k++) g.lineTo(x + Math.cos((k / 10) * TAU) * 19, y + Math.sin((k / 10) * TAU) * 19); g.closePath(); g.fillStyle = '#1e1a26'; g.fill(); g.strokeStyle = '#ff3d8b'; g.lineWidth = 3; g.stroke(); say('誤', x, y, TXT, 17);
            g.strokeStyle = '#9fe8ff'; g.lineWidth = 5; for (let k = 0; k < left; k++) { g.beginPath(); g.arc(x, y, 29, (k / 6) * TAU + 0.1, ((k + 1) / 6) * TAU - 0.1); g.stroke(); }
            if (!left) say('割れた！', x, y + 32, '#f4ff3a', 12);
          });
          break;
        }
      }
    }
  }

  // ---- 部品の組み立て ----
  let live = [];
  const view = (w, h, spec) => {
    const v = spec.scene ? new Scene(w, h, spec.scene, spec.n, spec.world) : spec.gauge ? new Gauge(w, h, spec.gauge, spec.lv) : new Field(w, h, spec);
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
  const shotWith = n => ({ id: 'shot', lv: 1, specials: n ? { color: n } : {}, dummy: true });
  const single = (W, H, spec) => el('span', 'pv', el('span', 'after', view(W, H, spec)));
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
    if (c.type === 'special') return c.id === 'color' ? pair(half, height, shotWith(c.lv - 1), shotWith(c.lv), 'いま', '取ると') : single(width, height, { scene: c.id, n: c.lv, world: w });
    return null;
  }
  // 図鑑用。Lv1 と Lv5 を並べる
  function forDex(id, width, height = 130) {
    const half = Math.floor((width - 6) / 2);
    if (SPECIALS[id]) return id === 'color' ? pair(half, height, shotWith(0), shotWith(1), 'なし', '取ると') : single(width, height, { scene: id, n: 1 });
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
