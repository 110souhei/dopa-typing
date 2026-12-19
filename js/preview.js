// 強化カードや図鑑に出す小さなアニメーション。「いま」と「取ったあと」を並べて動かす。
// 武器は本物の World と Renderer を小さな画面で動かすので、実際の効果とずれない。
(() => {
  'use strict';
  const Dopa = (globalThis.Dopa ??= {});
  const { World, Renderer, WEAPONS, PASSIVES, SPECIALS, MOODS, JAMS, UNIONS, LINES, RANK_AT, RANK_NAME, MAX_LV, UI: { el } } = Dopa;
  const TAU = Math.PI * 2, FONT = '700 13px "BIZ UDPGothic","Yu Gothic UI","Hiragino Sans","Noto Sans JP",sans-serif';

  // rate: 1秒あたりの打鍵数。tough: 的の硬さ（1発の威力の何倍か）。near/far: 的を置く距離。span: 縦に見える広さ
  const SHOW = {
    shot: { rate: 6, tough: 2.2, text: true }, bolt: { rate: 11, tough: 1.6 }, laser: { rate: 15, tough: 1.4 }, orbit: { rate: 5, tough: 2.5, near: 130, far: 200, span: 390 },
    nova: { rate: 8, tough: 2.2, near: 100, far: 215, span: 430 }, missile: { rate: 8, tough: 1.8 }, snipe: { rate: 10, tough: 2.4, text: true },
    sentry: { rate: 0, tough: 3 }, frost: { rate: 0, tough: 1.5, near: 120, far: 225, span: 430 }, mine: { rate: 0, tough: 1.4, near: 150, far: 215, spd: 46, span: 430 },
    ram: { rate: 0, tough: 2.2 }, necro: { rate: 7, tough: 1.5, shot: true }, clone: { rate: 6, tough: 2.2 },
    // 合体：2つを一緒に動かす。tough は先に書いた武器の威力が基準
    zap: { rate: 7, tough: 2.4, shot: true }, halo: { rate: 5, tough: 3, near: 130, far: 210, span: 430 }, redline: { rate: 10, tough: 1.2 }, burst: { rate: 8, tough: 2.5, near: 120, far: 215, span: 430 },
    bomber: { rate: 0, tough: 1.6 }, sticky: { rate: 0, tough: 2.5 }, volley: { rate: 6, tough: 2.2, shot: true }, static: { rate: 5, tough: 1.6, near: 130, far: 210, span: 400 },
    wail: { rate: 8, tough: 3, shot: true }, mirror: { rate: 12, tough: 3.5 }, glue: { rate: 8, tough: 5 }, mark: { rate: 10, tough: 3 },
  };
  // 図鑑など、ゲームの外で見せるときのステータス
  const PLAIN = { ad: 40, ap: 40, any: 40, spd: 150, acc: 50, hp: 130, army: 4 };
  const GRAY = '#b9b1c6'; // 的は目立たない色にして、攻撃のほうを見せる
  const canvas = (w, h) => { const c = el('canvas'); c.style.width = w + 'px'; c.style.height = h + 'px'; return c; };
  const seeded = n => () => { n = (n + 0x6d2b79f5) | 0; let t = Math.imul(n ^ (n >>> 15), 1 | n); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

  // ---- 本物のルールを動かす小さな戦場 ----
  class Field {
    // fix: 固定するステータス（なければ passives などから計算する）。of: 合体の2つ、union: 合体させるか。ref: 的の硬さを決めるLvと進化
    constructor(w, h, { id, lv, evo = null, passives = {}, specials = {}, fix = null, level = 1, of = null, union = false, ref = null, dummy = false }) {
      this.cv = canvas(w, h);
      const R = this.R = new Renderer(this.cv, { w, h, scale: dummy ? Math.min(h / 210, w / 240) : h / (SHOW[id].span || 340) }), o = this.o = dummy ? { ...SHOW[id], rate: Math.max(6, SHOW[id].rate) } : SHOW[id];
      R.textK = dummy ? 1.6 : o.text ? 1.9 : 0;
      if (dummy) R.cx = w * 0.27;
      const W = this.W = new World({ practice: true, difficulty: 'normal', rng: seeded(7), emit: (...a) => { if (!/^(comboMark|gaugeFull|heal)$/.test(a[0])) R.on(a[0], W, a[1], a[2], a[3], a[4]); } });
      const first = of ? of[0] : id, half = Math.min(h, w) / 2 / R.S;
      Object.assign(W, { enemies: [], level, weapons: { ...(o.shot ? { shot: 1 } : {}), ...Object.fromEntries((of || [id]).map(x => [x, lv])) }, evolved: evo ? { [id]: evo } : {}, passives, specials, main: evo || WEAPONS[first].line, updateSpawns: () => this.refill(), dropXp() {}, hurt() {}, mineArea: [85, 175] });
      if (first !== 'shot' && !o.shot) W.fireShot = () => {};
      if (fix) W.fix = fix;
      if (union) { W.unions[id] = true; W.fused = { [of[0]]: of[1], [of[1]]: of[0] }; }
      W.refresh(); W.planWave();
      this.hp = (o.shot && !of ? W.raw('shot') : W.raw(first)) * o.tough;
      if (ref) { const keep = [W.weapons, W.evolved]; W.weapons = { ...W.weapons, [id]: ref.lv }; W.evolved = ref.evo ? { [id]: ref.evo } : {}; this.hp = (o.shot ? W.raw('shot') : W.raw(id)) * o.tough * (ref.k || 1); [W.weapons, W.evolved] = keep; }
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
      if (o.shot) for (const e of W.enemies) e.pend = 0;
      W.spd = 150; W.clean = this.full ? 100 : 50; W.spin = 0.6; W.fever = 0; W.gauge = 0;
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
      Object.assign(this, { w, h, d, id, t: 0, was: s.from + s.add * (n - 1), now: s.from + s.add * n, stock: world ? world.rerolls : 3, hp: world ? world.maxHp : 100, fever: world ? world.s.feverLen : 8, line: k, pt: world ? world.points[k] : 5, up: world?.bonus || { atk: 70, hp: 100 }, atk: Math.round(world ? Math.max(world.s.ad, world.s.ap) * world.s.atkMul : 40), n, solo: !!world?.solo });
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
        case 'plan': { // 合体に必要なLvが下がる
          const c = t % 3.6, k = ease((c - 0.8) / 0.4), y = cy - 8, lv = c < 0.5 ? was : now;
          if (c < 1.3) { [['霊', '#c084ff', -1], ['雷', '#ff9a2e', 1]].forEach(([s, col, d]) => { const x = cx + d * 44 * (1 - k) + d * 14 * k; box(x, y, 36, 36, col); say(s, x, y, '#0b0a10', 20); }); say(`どちらも Lv${lv}`, cx, h - 15, c < 0.5 ? SUB : GOLD, 13); } else {
            const z = 42 * pop(c - 1.3);
            box(cx - z / 4, y, z / 2, z, '#c084ff', null, 2); box(cx + z / 4, y, z / 2, z, '#ff9a2e', null, 2); box(cx, y, z + 4, z + 4, null, GOLD, 8); say('霊', cx - z / 4, y, '#0b0a10', 16); say('雷', cx + z / 4, y, '#0b0a10', 16);
            say('合体！', cx, h - 15, GOLD, 14);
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
        case 'shelf': {
          const c = t % 2.8, gap = Math.min(30, (w - 92) / now), z = gap - 6;
          [['攻撃', 'atk'], ['ステータス', 'sts']].forEach(([name, kind], r) => {
            const y = h * (0.28 + 0.44 * r), one = this.solo && !r;
            say(name, 10, y, SUB, 12, 'left');
            for (let i = 0; i < (one ? 1 : now); i++) {
              const add = !one && i >= was, k = add ? ease((c - 0.5 - r * 0.2) / 0.25) : 1, zz = z * k * (add ? pop(c - 0.75 - r * 0.2) : 1);
              if (k) box(82 + gap * i + z / 2, y, zz, zz, add ? '#453804' : '#1e1a26', add ? GOLD : '#8f8899', kind === 'sts' ? zz / 2 : 5);
            }
          });
          break;
        }
        case 'solo': { // 4つが1つに集まり、Lvが上がり続ける
          const c = t % 5, k = ease((c - 0.6) / 0.6), got = c > 1.2, lv = got ? 5 + Math.floor((c - 1.2) * 4) : 5, y = cy - 8, beat = got ? pop(((c - 1.2) * 4) % 1 / 4) : 1;
          if (!got) [['雷', '#ff9a2e', -1.5], ['改', '#ff5fa2', -0.5], ['校', '#5aa9ff', 0.5], ['突', '#c084ff', 1.5]].forEach(([s, col, i]) => { if (i === 0.5) return; const x = cx + i * 46 * (1 - k) + 23 * k; box(x, y, 36, 36, col); say(s, x, y, '#0b0a10', 20); });
          const x = cx + 23 * (got ? Math.max(0, 1 - (c - 1.2) * 5) : 1), z = (got ? Math.min(58, 38 + (lv - 5) * 1.6) : 36) * beat;
          box(x, y, z, z, '#5aa9ff', got ? GOLD : null, 8); say('校', x, y, '#0b0a10', z * 0.56);
          say(got ? `Lv${lv}${c > 4 ? '…まだ伸びる' : ''}` : '残した1つに集まる', cx, h - 14, got ? GOLD : SUB, got ? 15 : 12);
          break;
        }
        case 'brawn': case 'vigor': {
          const hpUp = id === 'brawn', rate = SPECIALS[id].add / 100, from = hpUp ? this.up.atk : this.up.hp, base = hpUp ? this.up.hp : this.atk, a = Math.round(from * rate * (this.n - 1)), add = Math.round(from * rate * this.n) - a;
          const ATK = '#f4ff3a', HP = '#2fd45f', c1 = hpUp ? ATK : HP, c2 = hpUp ? HP : ATK, c = t % 3.2, k = ease((c - 0.7) / 0.6), x0 = 12, bw = w - 24, fmt = v => (hpUp ? `${100 + v}` : `${v}`);
          const y1 = h * 0.34, y2 = h * 0.82, full = (hpUp ? 100 : 0) + base + a + add || 1, was2 = ((hpUp ? 100 : 0) + base + a) / full;
          say(hpUp ? '物攻と魔攻の伸び' : '最大HPの伸び', x0, y1 - 18, SUB, 12, 'left'); say(`+${Math.round(from)}`, w - x0, y1 - 18, TXT, 13, 'right');
          bar(x0, y1, bw, 1, c1, 11);
          if (c > 0.7 && c < 1.5) for (let i = 0; i < 5; i++) { const q = Math.max(0, Math.min(1, (c - 0.7 - i * 0.05) / 0.45)); if (q > 0 && q < 1) { g.fillStyle = GOLD; g.beginPath(); g.arc(x0 + bw * (0.2 + i * 0.15) + (x0 + bw * was2 - x0 - bw * (0.2 + i * 0.15)) * q, y1 + (y2 - y1) * q, 3.5, 0, TAU); g.fill(); } }
          say(hpUp ? '最大HP' : '物攻と魔攻', x0, y2 - 18, SUB, 12, 'left'); say(`${fmt(Math.round(base + a + add * k))}${k === 1 ? `（+${add}）` : ''}`, w - x0, y2 - 18, k === 1 ? GOLD : TXT, 13, 'right');
          bar(x0, y2, bw, was2 + (1 - was2) * k, GOLD, 11); bar(x0, y2, bw * was2 || 1, 1, c2, 11);
          break;
        }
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

  // ---- 妨害・敵の勢い・対戦用アイテム：1枚の絵で見せる ----
  class Skit {
    constructor(w, h, id) { this.cv = canvas(w, h); const d = Math.min(globalThis.devicePixelRatio || 1, 2); this.cv.width = w * d; this.cv.height = h * d; Object.assign(this, { w, h, d, id, t: 0 }); }
    tick(dt) {
      const g = this.cv.getContext('2d'), { w, h, id } = this, t = (this.t += dt), cx = w / 2, cy = h / 2, INK = '#0b0a10', YEL = '#f4ff3a', RED = '#ff5252', BLUE = '#4f8dff', G = '#8f889e', TXT = '#f5f2ea';
      const ease = k => { k = Math.max(0, Math.min(1, k)); return k * k * (3 - 2 * k); };
      g.setTransform(this.d, 0, 0, this.d, 0, 0); g.globalAlpha = 1; g.fillStyle = INK; g.fillRect(0, 0, w, h);
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
      const say = (s, x, y, c = TXT, z = 13) => { g.font = FONT.replace('13px', z + 'px'); g.fillStyle = c; g.fillText(s, x, y); };
      const key = (x, y, z, c, s = '') => { g.fillStyle = '#4d4a2a'; g.beginPath(); g.roundRect(x - z / 2 - 1, y - z / 2 + 3, z + 2, z, z * 0.2); g.fill(); g.fillStyle = c; g.beginPath(); g.roundRect(x - z / 2, y - z / 2 - 1, z, z - 1, z * 0.18); g.fill(); if (s) say(s, x, y, INK, z * 0.62); };
      const foe = (x, y, r, c = G, fill = false) => { g.beginPath(); for (let i = 0; i < 6; i++) g.lineTo(x + Math.cos(i * TAU / 6 - 1.57) * r, y + Math.sin(i * TAU / 6 - 1.57) * r); g.closePath(); g.fillStyle = '#17101c'; g.fill(); if (fill) { g.globalAlpha = 0.5; g.fillStyle = c; g.fill(); g.globalAlpha = 1; } g.strokeStyle = c; g.lineWidth = 2; g.stroke(); };
      const heart = (x, y, k, wd = 40) => { g.fillStyle = '#332d3e'; g.fillRect(x - wd / 2, y, wd, 6); g.fillStyle = k < 0.35 ? RED : '#2fd45f'; g.fillRect(x - wd / 2, y, wd * k, 6); };
      const ring = (x, y, r, n, from, gone = 1) => { for (let i = 0; i < n; i++) { const a = i * 2.4 + 0.4, k = (t * 0.22 + i / n) % 1; foe(x + Math.cos(a) * (r - (r - from) * k) * (w / h) * 0.72, y + Math.sin(a) * (r - (r - from) * k) * 0.8, 7 * gone); } };
      switch (id) {
        case 'drunk': { // 文章が波打つ
          const s = [...'あれ…文字がゆれる'], k = 0.3 + 0.7 * Math.abs(Math.sin(t * 0.7));
          s.forEach((c, i) => { g.save(); g.translate(cx + (i - (s.length - 1) / 2) * 24 + Math.sin(t * 2 + i) * 6 * k, cy + Math.sin(t * 3 + i * 0.8) * 20 * k); g.rotate(Math.sin(t * 2.2 + i) * 0.4 * k); say(c, 0, 0, i % 3 ? TXT : '#ffb0c8', 22); g.restore(); });
          break;
        }
        case 'dark': { // 次に打つ文字だけが、墨にまぎれる
          const c = t % 3.4, k = ease(c / 0.8) * (c > 2.8 ? 1 - ease((c - 2.8) / 0.5) : 1), s = [...'次の文字は'];
          s.forEach((x, i) => { g.globalAlpha = i === 0 ? 1 : 1 - 0.72 * k; say(x, cx + (i - 2) * 32, cy - 14, i === 0 ? '#8d9411' : TXT, 27); });
          g.globalAlpha = 1; key(cx, cy + 25, 27, YEL); g.globalAlpha = 1 - 0.85 * k; say('N', cx, cy + 25, INK, 17); g.globalAlpha = 1;
          [[10, 34, 17], [44, 26, 14], [-16, 24, 12]].forEach(([x, a, b], i) => { g.globalAlpha = 0.78 * k; g.fillStyle = '#050408'; g.beginPath(); g.ellipse(cx + x + Math.sin(t * 1.3 + i) * 9, cy - 13 + Math.cos(t + i) * 4, a, b, 0.2 * i, 0, TAU); g.fill(); }); g.globalAlpha = 1;
          break;
        }
        case 'flip': case 'turn': { // 同じ場面が、左右（または上下左右）にひっくり返る
          const c = t % 3.6, k = ease((c - 0.9) / 0.5) * (c > 3 ? 1 - ease((c - 3) / 0.5) : 1);
          g.save(); g.translate(cx, cy); if (id === 'flip') g.scale(Math.cos(k * Math.PI) || 0.01, 1); else g.rotate(k * Math.PI);
          key(-58, 0, 26, YEL, 'K'); say('打てない', 22, -10, TXT, 25); say('utenai', 22, 16, '#a19bab', 15); foe(88, -24, 9); foe(-96, 22, 9);
          g.restore();
          if (id === 'flip') { g.strokeStyle = RED; g.lineWidth = 2; g.setLineDash([5, 5]); g.beginPath(); g.moveTo(cx, 6); g.lineTo(cx, h - 6); g.stroke(); g.setLineDash([]); } else { g.fillStyle = RED; g.beginPath(); g.arc(cx, cy, 4, 0, TAU); g.fill(); }
          break;
        }
        case 'dream': { // めくると、別のカード
          const c = t % 2.8, k = c < 1.1 ? 0 : c < 1.5 ? (c - 1.1) / 0.4 : 1, sx = Math.abs(Math.cos(k * Math.PI)), real = k > 0.5;
          g.save(); g.translate(cx, cy - 6); g.scale(Math.max(0.04, sx), 1); g.fillStyle = real ? '#3a1020' : '#453804'; g.strokeStyle = real ? RED : '#ffd84a'; g.lineWidth = 3; g.beginPath(); g.roundRect(-27, -34, 54, 68, 7); g.fill(); g.stroke(); say(real ? '薄' : '極', 0, 0, real ? '#ff9a9a' : '#ffd84a', 34); g.restore();
          say(real ? 'じつは、ちがうカード' : '強そうなカード…？', cx, h - 12, '#c9c3d2', 12);
          break;
        }
        case 'lies': {
          const n = Math.floor(t / 1.1) % 4, lines = ['のこり3秒！', 'ボスが3体くる！', 'キミの点数、半分！', 'オヤツの時間だよ！'], k = Math.min(1, (t % 1.1) * 7);
          g.save(); g.translate(42, cy + 4); g.scale(0.4, 0.4); Dopa.Art.parrot(g, t, { talk: Math.abs(Math.sin(t * 17)), mood: 'lie' }); g.restore();
          g.font = FONT.replace('13px', '14px'); const bw = Math.min(w - 88, g.measureText(lines[n]).width + 20);
          g.fillStyle = TXT; g.beginPath(); g.roundRect(80, cy - 16 * k, bw, 32 * k, 8); g.fill(); g.beginPath(); g.moveTo(82, cy - 4); g.lineTo(72, cy + 3); g.lineTo(82, cy + 7); g.fill(); if (k === 1) say(lines[n], 80 + bw / 2, cy, INK, 14);
          break;
        }
        case 'tiger': {
          const k = ease(t / 1), z = h / 250;
          g.save(); g.translate(cx, cy + 8 + (1 - k) * 60); g.scale(z, z); Dopa.Art.halo(g, t, 1); Dopa.Art.tiger(g, t, { open: Math.max(0, Math.sin(t * 6)) * 0.8 * (t % 4 < 2 ? 1 : 0) }); g.restore();
          break;
        }
        case 'mirror': { // 飛んできた妨害が、はね返る
          const c = t % 2, go = c < 0.8 ? c / 0.8 : 1, back = c > 0.8 ? (c - 0.8) / 0.8 : 0, x = w - 34 + (cx - 18 - w + 34) * (go - back), y = cy - 6;
          key(34, y, 30, YEL, 'K'); key(w - 22, y, 24, BLUE);
          g.strokeStyle = '#e9f4ff'; g.lineWidth = c > 0.75 && c < 1 ? 8 : 4; g.beginPath(); g.arc(34, y, cx - 62, -0.7, 0.7); g.stroke();
          if (c < 1.62) { g.fillStyle = RED; g.beginPath(); for (let i = 0; i < 16; i++) { const r = i % 2 ? 10 : 15; g.lineTo(x + Math.cos(i * TAU / 16) * r, y + Math.sin(i * TAU / 16) * r); } g.fill(); say('闇', x, y, INK, 13); }
          say('妨害を、そのまま返す', cx, h - 12, '#c9c3d2', 12);
          break;
        }
        case 'watch': { // 止まっているあいだだけ、敵が動かない
          const c = t % 5, still = c > 1 && c < 4, move = c < 1 ? c : c > 4 ? c - 3 : 1;
          for (let i = 0; i < 8; i++) { const a = i * 0.83 + 0.3, r = 100 - ((move * 22 + i * 11) % 60); foe(cx + Math.cos(a) * r * 1.05, cy + Math.sin(a) * r * 0.5, 8, still ? '#9fe8ff' : G); }
          g.fillStyle = '#17131f'; g.strokeStyle = still ? '#9fe8ff' : '#8f8899'; g.lineWidth = 4; g.beginPath(); g.arc(cx, cy, 25, 0, TAU); g.fill(); g.stroke(); g.fillStyle = g.strokeStyle; g.fillRect(cx - 4, cy - 35, 8, 8);
          if (still) { g.fillStyle = 'rgba(159,232,255,.4)'; g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, 20, -Math.PI / 2, -Math.PI / 2 + TAU * (1 - (c - 1) / 3)); g.fill(); }
          say(still ? String(Math.ceil(4 - c)) : '▶', cx, cy, TXT, 18);
          break;
        }
        case 'finish': {
          [[cx - 62, 1], [cx + 62, 0.2]].forEach(([x, hp]) => { key(x, cy + 2, 28, hp < 0.5 ? RED : BLUE); heart(x, cy + 26, hp); });
          for (let i = 0; i < 6; i++) { const k = (t * 0.7 + i / 6) % 1, to = i % 6 ? cx + 62 : cx - 62; foe(cx + (to - cx) * ease(k), 10 + (cy - 16) * k, 6, YEL, true); }
          break;
        }
        case 'hide': case 'lure': {
          const come = id === 'lure', xs = [cx - 76, cx, cx + 76];
          xs.forEach((x, i) => { g.globalAlpha = i === 1 && !come ? 0.35 : 1; key(x, h - 26, 26, i === 1 ? YEL : '#8f889e', i === 1 ? '自' : ''); g.globalAlpha = 1; });
          for (let i = 0; i < 7; i++) { const k = (t * 0.6 + i / 7) % 1, to = xs[come ? (i % 7 === 3 ? 0 : 1) : i % 2 ? 0 : 2]; foe(cx + (i - 3) * 22 + (to - cx - (i - 3) * 22) * ease(k), 10 + (h - 52) * k, 6, RED, true); }
          break;
        }
        case 'taunt': case 'calm': {
          const up = id === 'taunt', half = w / 2;
          [[half / 2, 6, 'いま'], [half * 1.5, up ? 11 : 3, '取ると']].forEach(([x, n, name], i) => { g.save(); g.beginPath(); g.rect(i * half, 0, half, h); g.clip(); for (let j = 0; j < n; j++) { const a = j * 2.4 + 0.4, k = (t * (i && up ? 0.34 : i ? 0.16 : 0.22) + j / n) % 1, r = 62 - 42 * k; foe(x + Math.cos(a) * r, cy + 6 + Math.sin(a) * r * 0.72, i && up ? 8.5 : i ? 6 : 7, i && up ? RED : G); } key(x, cy + 6, 22, YEL); g.restore(); say(name, i * half + 26, 11, i ? '#ddd7e6' : '#c9c3d2', 12); });
          g.fillStyle = '#3a3347'; g.fillRect(half - 1, 0, 2, h);
          break;
        }
      }
    }
  }

  // ---- 部品の組み立て ----
  let live = [];
  const view = (w, h, spec) => {
    const v = spec.skit ? new Skit(w, h, spec.skit) : spec.scene ? new Scene(w, h, spec.scene, spec.n, spec.world) : spec.gauge ? new Gauge(w, h, spec.gauge, spec.lv) : new Field(w, h, spec);
    if (spec.full) v.full = true;
    live.push(v);
    return v.cv;
  };
  // 強化の種類ごとに、違いが見えやすい場面を選ぶ
  function passiveSpec(id, lv, w) {
    const passives = lv ? { [id]: lv } : {}, level = w?.level || 12;
    if (['hp', 'regen', 'guard', 'dopa', 'xp'].includes(id)) return { gauge: id, lv };
    if (id === 'swift' || id === 'crew') return { id: 'ram', lv: 1, passives, level };
    if (id === 'bond') return { id: 'ram', lv: 1, passives, level, dummy: true };
    if (id === 'haste') return { id: 'bolt', lv: Math.max(2, w?.weapons.bolt || 0), passives, level };
    if (id === 'area') return { id: 'nova', lv: 1, passives, level };
    if (id === 'atk') return { id: 'snipe', lv: 2, passives, level, dummy: true }; // 反映率の高い武器で、伸びを見せる
    if (id === 'mag') return { id: 'laser', lv: 2, passives, level, dummy: true };
    return { id: 'shot', lv: 3, passives, level, dummy: true, full: true };
  }
  const shotWith = (n, w) => ({ id: 'shot', lv: 3, level: w?.level || 12, specials: n ? { color: n } : {}, dummy: true });
  const single = (W, H, spec) => el('span', 'pv', el('span', 'after', view(W, H, spec)));
  const pair = (W, H, a, b, la, lb) => el('span', 'pv', el('span', '', view(W, H, a), el('small', '', la)), el('span', 'after', view(W, H, b), el('small', '', lb)));

  // 合体：別々に使っているときと、合体したあと
  const unionPair = (id, half, height, fix, lv) => { const of = UNIONS[id].of; return pair(half, height, { id, of, lv, fix }, { id, of, lv, fix, union: true }, 'いま', '合体すると'); };

  // カード用。c: 選択肢、w: いまの World
  function forChoice(c, w, width = 254, height = 108) {
    const half = Math.floor((width - 6) / 2);
    if (c.type === 'passive') { const old = c.lv - (c.step || 1); return pair(half, height, passiveSpec(c.id, old, w), passiveSpec(c.id, c.lv, w), old ? `いま Lv${old}` : 'いま', `取ると Lv${c.lv}`); }
    if (c.type === 'weapon') {
      const old = c.lv - (c.step || 1), evo = w.evolved[c.id], ref = { lv: c.lv, evo }, fix = w.st;
      if (!old) return el('span', 'pv', el('span', 'after', view(width, height, { id: c.id, lv: c.lv, fix }), el('small', '', 'こう攻撃する')));
      return pair(half, height, { id: c.id, lv: old, evo, ref, fix }, { id: c.id, lv: c.lv, evo, ref, fix }, `いま Lv${old}`, `取ると Lv${c.lv}`);
    }
    if (c.type === 'evolve') { const lv = Math.max(MAX_LV, w.weapons[c.id] || 0), ref = { lv, k: 1.4 }, fix = w.st; return pair(half, height, { id: c.id, lv, ref, fix }, { id: c.id, lv, evo: c.line, ref, fix }, `いま Lv${lv}`, '進化すると'); }
    if (c.type === 'union') return unionPair(c.id, half, height, w.st, Math.max(...UNIONS[c.id].of.map(id => w.weapons[id])));
    if (c.type === 'mood' || SPECIALS[c.id]?.vs) return single(width, height, { skit: c.id });
    if (c.type === 'special') return c.id === 'color' ? pair(half, height, shotWith(c.lv - 1, w), shotWith(c.lv, w), 'いま', '取ると') : single(width, height, { scene: c.id, n: c.lv, world: w });
    return null;
  }
  // 図鑑用。Lv1 と Lv5 を並べる
  function forDex(id, width, height = 130) {
    const half = Math.floor((width - 6) / 2);
    if (JAMS[id] || MOODS[id] || SPECIALS[id]?.vs) return single(width, height, { skit: id });
    if (SPECIALS[id]) return id === 'color' ? pair(half, height, shotWith(0), shotWith(1), 'なし', '取ると') : single(width, height, { scene: id, n: 1 });
    if (PASSIVES[id]) return pair(half, height, passiveSpec(id, 1), passiveSpec(id, 5), 'Lv1', 'Lv5');
    const ref = { lv: 3 }, fix = PLAIN;
    return pair(half, height, { id, lv: 1, ref, fix }, { id, lv: 5, ref, fix }, 'Lv1', 'Lv5');
  }
  const forUnion = (id, width, height = 130) => unionPair(id, Math.floor((width - 6) / 2), height, PLAIN, 3);

  Dopa.Preview = {
    forChoice, forDex, forUnion,
    clear() { live = []; },
    tick(dt) { if (live.length && !live[0].cv.isConnected) live = live.filter(v => v.cv.isConnected); for (const v of live) v.tick(Math.min(dt, 1 / 30)); },
    get count() { return live.length; },
  };
})();
