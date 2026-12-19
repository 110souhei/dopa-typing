// 描画。World を読んで絵にするだけで、ゲームの状態は変えない。
(() => {
  'use strict';
  const Dopa = (globalThis.Dopa ??= {});
  const { ENEMIES, LINES, TYPES } = Dopa;
  const TAU = Math.PI * 2;
  const FONT = '"BIZ UDPGothic","Yu Gothic UI","Hiragino Sans","Noto Sans JP",sans-serif';
  const DISPLAY = `"Dopa Display",${FONT}`;
  const CELL = 46;
  const INK = '#0b0a10';
  // 弾や効果の色は、アイテムの系統の色にそろえる
  const SPEED = LINES.speed.color, EXACT = LINES.exact.color, DEFEND = LINES.defend.color, SUMMON = LINES.summon.color;
  const HP = '#2fd45f', XP = '#4b9bff';
  const CRIT = { phys: '#ff5a36', magic: '#12e6d6', true: '#ffffff' }; // ダメージの数字は、種類ごとの色。クリティカルは濃く大きく
  const HARD = 40; // この防御から、見た目で知らせる

  // コンボで蛍光マーカーの色が変わる
  const TIERS = [[300, 'rainbow'], [200, '#ff3d8b'], [120, '#ff9a2e'], [60, '#35d0ff'], [25, '#3dffa2'], [0, '#f4ff3a']];
  const tierIndex = combo => TIERS.length - 1 - TIERS.findIndex(t => combo >= t[0]);
  function tierColor(combo, time) {
    const c = TIERS.find(t => combo >= t[0])[1];
    return c === 'rainbow' ? `hsl(${(time * 150) % 360} 100% 66%)` : c;
  }

  class Renderer {
    // mini: {w, h, scale} を渡すと、カードの中の小さな画面として描く
    constructor(canvas, mini = null) {
      this.cv = canvas; this.mini = mini; this.textK = 1;
      this.g = canvas.getContext('2d', { alpha: false });
      this.calm = !!mini;
      this.reset();
      this.resize();
    }
    reset() {
      this.parts = []; this.texts = []; this.rings = []; this.bolts = []; this.beams = []; this.marks = [];
      this.shake = 0; this.press = 0; this.recoil = 0; this.flash = 0; this.hurtT = 0; this.time = 0; this.aim = -Math.PI / 2;
      this.cell = 0;
      if (this.paper) this.clearPaper();
    }
    resize() {
      const dpr = Math.min(globalThis.devicePixelRatio || 1, 2);
      const w = this.mini?.w ?? innerWidth - (Dopa.debug?.inset || 0), h = this.mini?.h ?? innerHeight;
      this.w = w; this.h = h; this.dpr = dpr;
      this.cv.width = Math.round(w * dpr); this.cv.height = Math.round(h * dpr);
      this.S = this.mini?.scale ?? Math.min(w / 1240, h / 860);
      this.cx = w / 2; this.cy = h * (this.mini ? 0.5 : 0.46);
      this.px = this.S * dpr;
      this.sprites = new Map();
      this.paper = document.createElement('canvas');
      this.paper.width = this.cv.width; this.paper.height = this.cv.height;
      this.cols = Math.ceil(w / this.S / CELL) + 1; this.rows = Math.ceil(h / this.S / CELL) + 1;
      this.cell = 0;
      this.clearPaper();
    }

    // ---- 原稿用紙の床 ----
    clearPaper() {
      const g = this.paper.getContext('2d'), c = CELL * this.px;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.fillStyle = INK; g.fillRect(0, 0, this.paper.width, this.paper.height);
      g.strokeStyle = 'rgba(255,93,58,.13)'; g.lineWidth = Math.max(1, this.px);
      const ox = this.paper.width / 2 - c / 2;
      g.beginPath();
      for (let x = ox % (c * 1.25); x < this.paper.width; x += c * 1.25) { g.rect(x, -1, c, this.paper.height + 2); }
      for (let x = ox % (c * 1.25); x < this.paper.width; x += c * 1.25) for (let y = 0; y < this.paper.height; y += c) { g.moveTo(x, y); g.lineTo(x + c, y); }
      g.stroke();
      const v = g.createRadialGradient(this.cx * this.dpr, this.cy * this.dpr, 60 * this.px, this.cx * this.dpr, this.cy * this.dpr, 720 * this.px);
      v.addColorStop(0, 'rgba(11,10,16,0)'); v.addColorStop(1, 'rgba(5,4,8,.75)');
      g.fillStyle = v; g.fillRect(0, 0, this.paper.width, this.paper.height);
    }
    // 打った文を縦書きで右から刻む
    write(str, color) {
      const g = this.paper.getContext('2d'), c = CELL * this.px, pitch = c * 1.25;
      const ox = (this.paper.width / 2 - c / 2) % pitch, cols = Math.floor((this.paper.width - ox) / pitch), rows = Math.floor(this.paper.height / c);
      if (cols < 1 || rows < 1) return;
      g.font = `700 ${c * 0.66}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      for (const ch of str) {
        if (ch === ' ' || ch === '　') { this.cell++; continue; }
        if (this.cell >= cols * rows) { this.cell = 0; this.clearPaper(); g.font = `700 ${c * 0.66}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; }
        const col = Math.floor(this.cell / rows), row = this.cell % rows;
        const x = ox + (cols - 1 - col) * pitch + c / 2, y = row * c + c / 2;
        if (y < 210 * this.dpr && (x > this.paper.width - 250 * this.dpr || x < 290 * this.dpr)) { this.cell += Math.max(1, Math.ceil((210 * this.dpr - y) / c)); this.write(str.slice(str.indexOf(ch)), color); return; } // 数値表示の下は空ける
        g.globalAlpha = 0.17; g.fillStyle = color;
        if (/[ー〜～…]/.test(ch)) { g.save(); g.translate(x, y); g.rotate(Math.PI / 2); g.fillText(ch, 0, 0); g.restore(); } else g.fillText(ch, /[、。]/.test(ch) ? x + c * 0.4 : x, /[、。]/.test(ch) ? y - c * 0.4 : y);
        g.globalAlpha = 1;
        this.cell++;
      }
    }
    newPage() { this.cell = 0; this.clearPaper(); }

    // ---- スプライト ----
    sprite(key, size, paint) {
      let s = this.sprites.get(key);
      if (!s) {
        if (this.sprites.size > 500) this.sprites.clear();
        s = document.createElement('canvas');
        s.width = s.height = Math.max(2, Math.ceil(size * this.px));
        const g = s.getContext('2d');
        g.scale(this.px, this.px); g.translate(size / 2, size / 2);
        g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
        paint(g);
        s.size = size;
        this.sprites.set(key, s);
      }
      return s;
    }
    stamp(s, x, y, rot = 0, scale = 1, alpha = 1) {
      const g = this.g, z = s.size * scale;
      g.globalAlpha = alpha;
      if (rot) { g.save(); g.translate(x, y); g.rotate(rot); g.drawImage(s, -z / 2, -z / 2, z, z); g.restore(); } else g.drawImage(s, x - z / 2, y - z / 2, z, z);
      g.globalAlpha = 1;
    }
    poly(g, r, sides, rot = -Math.PI / 2) {
      g.beginPath();
      for (let i = 0; i < sides; i++) { const a = rot + (i * TAU) / sides; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
      g.closePath();
    }
    enemySprite(e, frame, white) {
      const k = ENEMIES[e.kind];
      return this.sprite(`e${e.kind}${e.glyph}${e.color}${frame}${white ? 'w' : ''}${e.r}${e.from ? 'F' : ''}${e.ar >= HARD ? 'A' : ''}${e.mr >= HARD ? 'M' : ''}`, e.r * (e.ar >= HARD || e.mr >= HARD ? 2.9 : 2) + 44, g => {
        const r = e.r, c = white ? '#fff' : e.color;
        if (e.kind === 'shot') {
          g.shadowColor = c; g.shadowBlur = 14 * this.px;
          g.fillStyle = c; g.beginPath(); g.arc(0, 0, r * 0.8, 0, TAU); g.fill();
          g.shadowBlur = 0; g.fillStyle = '#fff'; g.beginPath(); g.arc(0, 0, r * 0.4, 0, TAU); g.fill();
          return;
        }
        g.shadowColor = c; g.shadowBlur = 16 * this.px;
        this.poly(g, r, k.sides);
        g.fillStyle = white ? '#fff' : '#17101c'; g.fill();
        if (e.from && !white) { g.globalAlpha = 0.5; g.fillStyle = c; g.fill(); g.globalAlpha = 1; } // 対戦：だれかから来た敵は、その人の色で塗る
        g.lineWidth = e.boss ? 5 : 2.6; g.strokeStyle = c; g.stroke();
        g.shadowBlur = 0;
        if (e.boss) { this.poly(g, r * 0.82, k.sides, 0); g.lineWidth = 1.5; g.globalAlpha = 0.6; g.stroke(); g.globalAlpha = 1; }
        if (!white && e.ar >= HARD) { this.poly(g, r * 1.24, k.sides); g.lineWidth = e.boss ? 4 : 2.6; g.globalAlpha = 0.9; g.stroke(); g.globalAlpha = 1; } // 物防が高い：枠が二重
        if (!white && e.mr >= HARD) { g.setLineDash([3, 4.5]); g.lineWidth = 2.6; g.strokeStyle = TYPES.magic.color; g.beginPath(); g.arc(0, 0, r * (e.ar >= HARD ? 1.4 : 1.2), 0, TAU); g.stroke(); g.setLineDash([]); g.strokeStyle = c; } // 魔防が高い：まわりに点線の輪
        // 文字化け：色ズレと横ずれ
        g.font = `700 ${r * (e.kind === 'swift' ? 1.05 : 1.2)}px ${e.boss ? DISPLAY : FONT}`;
        const dy = e.kind === 'swift' ? r * 0.14 : r * 0.06;
        if (white) { g.fillStyle = e.color; g.fillText(e.glyph, 0, dy); return; }
        const j = frame ? 2.4 : 1.1;
        g.globalCompositeOperation = 'lighter';
        g.fillStyle = 'rgba(255,40,110,.85)'; g.fillText(e.glyph, -j, dy);
        g.fillStyle = 'rgba(40,210,255,.85)'; g.fillText(e.glyph, j, dy);
        g.fillStyle = 'rgba(255,255,160,.5)'; g.fillText(e.glyph, 0, dy);
        g.globalCompositeOperation = 'source-over';
        if (frame) { // 一部の行だけ横にずれる
          const z = g.canvas.width, y = Math.floor(z * 0.46), hh = Math.max(2, Math.floor(z * 0.09));
          const img = g.getImageData(0, y, z, hh);
          g.putImageData(img, Math.round(3 * this.px), y);
        }
      });
    }
    // よみがえった敵：敵は「黒地に色の枠」、味方は「紫の塗りに白い枠」で見分ける
    allySprite(a) {
      return this.sprite(`a${a.of}${a.glyph}${a.r}`, a.r * 2 + 36, g => {
        g.shadowColor = SUMMON; g.shadowBlur = 14 * this.px;
        this.poly(g, a.r, ENEMIES[a.of].sides);
        g.fillStyle = SUMMON; g.fill(); g.shadowBlur = 0;
        g.lineWidth = a.r > 28 ? 4 : 2.4; g.strokeStyle = '#fff'; g.stroke();
        g.font = `700 ${a.r * 1.15}px ${FONT}`; g.fillStyle = INK; g.fillText(a.glyph, 0, a.r * (a.of === 'swift' ? 0.16 : 0.06));
      });
    }
    drawAllies(w, ui, t) {
      const ram = this.sprite('ram', 56, g => { // 突撃ドローン：進む向きにとがった三角
        g.shadowColor = SUMMON; g.shadowBlur = 13 * this.px;
        g.beginPath(); g.moveTo(15, 0); g.lineTo(-10, -11); g.lineTo(-5, 0); g.lineTo(-10, 11); g.closePath();
        g.fillStyle = SUMMON; g.fill(); g.shadowBlur = 0; g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke();
      });
      for (const a of w.allies) {
        const pop = Math.min(1, a.t / 0.25), fade = a.life < 2 ? 0.55 + 0.45 * Math.sin(t * 18) : 1, face = Math.atan2(a.vy, a.vx);
        if (a.kind === 'ram') this.stamp(ram, a.x, a.y, a.cd > 0 ? face + Math.PI : face, pop); // 当たった直後は、はね返っても前を向いたまま
        else if (a.kind === 'necro') this.stamp(this.allySprite(a), a.x, a.y, a.of === 'swift' ? face + Math.PI / 2 : Math.sin(t * 3 + a.seat) * 0.13, 0.5 + 0.5 * pop, fade);
        else this.stamp(this.glyphSprite(a.glyph || '言', SUMMON, 24), a.x, a.y, Math.sin(t * 5 + a.seat) * 0.2, 0.5 + 0.5 * pop, fade);
      }
      if (!w.weapons.clone) return;
      const key = ui.key === ' ' ? '␣' : (ui.key || '').toUpperCase(), p = this.press;
      const s = this.sprite('clone' + key, 60, g => { // 影武者：自機と同じ形の、小さなキーキャップ
        g.fillStyle = '#4a2f66'; g.beginPath(); g.roundRect(-16, -12, 32, 31, 7); g.fill();
        g.shadowColor = SUMMON; g.shadowBlur = 12 * this.px; g.fillStyle = SUMMON; g.beginPath(); g.roundRect(-14, -16, 28, 27, 5); g.fill();
        g.shadowBlur = 0; g.fillStyle = INK; g.font = `700 17px ${DISPLAY}`; g.fillText(key, 0, -2);
      });
      for (const [x, y] of w.clones()) this.stamp(s, x, y + p * 3);
    }
    glyphSprite(ch, color, size) {
      return this.sprite(`g${ch}${color}${size}`, size * 2.2, g => {
        g.font = `800 ${size}px ${FONT}`;
        g.shadowColor = color; g.shadowBlur = 10 * this.px;
        g.fillStyle = color; g.fillText(ch, 0, 0);
        g.shadowBlur = 0; g.fillStyle = 'rgba(255,255,255,.75)'; g.fillText(ch, 0, 0);
      });
    }

    // ---- 演出の受け口 ----
    burst(x, y, color, n, pow = 1) {
      if (this.parts.length > 420) n = Math.ceil(n / 4);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * TAU, v = (60 + Math.random() * 260) * pow;
        this.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.25 + Math.random() * 0.4, t: 0, color, len: 4 + Math.random() * 9 * pow, w: 1.5 + Math.random() * 2.5 });
      }
    }
    ring(x, y, r, color, dur = 0.4, w = 5, from = 0) { this.rings.push({ x, y, r, color, dur, w, from, t: 0 }); }
    text(x, y, str, color, size = 18, dur = 0.7, rise = 46) {
      if (this.texts.length > 70) this.texts.shift();
      const o = { x, y, str, color, size, dur, rise, t: 0 };
      this.texts.push(o);
      return o;
    }
    quake(n) { if (!this.calm) this.shake = Math.min(22, Math.max(this.shake, n)); }
    on(type, w, a, b, c, d) {
      switch (type) {
        case 'shoot': this.press = 1; if (a) this.aim = Math.atan2(a.y, a.x); break;
        case 'hit': {
          if (a.kind === 'shot') break;
          const o = a.txt;
          if (o && o.t < 0.16 && !c) { o.sum += b; o.str = String(Math.round(o.sum)); o.size = Math.min(30, o.size + 1.5); } else {
            a.txt = this.text(a.x + (Math.random() - 0.5) * a.r, a.y - a.r, String(Math.round(b)) + (c ? '!' : ''), c ? CRIT[d] : TYPES[d]?.color || '#fff', c ? 24 : 16, c ? 0.7 : 0.5);
            a.txt.sum = b;
          }
          if (c) this.burst(a.x, a.y, CRIT[d] || '#fff', 5);
          break;
        }
        case 'kill':
          this.burst(a.x, a.y, a.color, a.boss ? 90 : 7 + a.r * 0.3, a.boss ? 2.6 : 1);
          this.ring(a.x, a.y, a.r * (a.boss ? 6 : 2.1), a.color, a.boss ? 0.8 : 0.28, a.boss ? 12 : 3);
          if (a.r > 24) this.quake(a.boss ? 22 : 4);
          break;
        case 'pop': this.burst(a.x, a.y, a.color, 5, 0.7); break;
        case 'nova': this.ring(0, 0, a, EXACT, 0.36, 9, 30); if (b) this.ring(0, 0, a * 0.66, '#fff', 0.5, 7, 10); break;
        case 'counter': this.ring(0, 0, a, DEFEND, 0.4, 14, 30); break;
        case 'snipe': for (const [x, y, r] of a) this.marks.push({ x, y, r: r + 16, t: 0, full: b }); this.quake(3); break;
        case 'bolt': this.bolts.push({ pts: a, t: 0 }); this.quake(2); break;
        case 'laser': for (const ang of a) this.beams.push({ a: ang, w: b, t: 0, x: c || 0, y: d || 0, color: SPEED }); if (c === undefined) this.quake(5); break;
        case 'redline': for (const ang of a) this.beams.push({ a: ang, w: b, t: 0, x: 0, y: 0, color: EXACT }); this.quake(4); break;
        case 'wail': this.ring(a, b, c, EXACT, 0.36, 5, 12); break;
        case 'raise': this.ring(a.x, a.y, 44, SUMMON, 0.4, 5, 8); this.burst(a.x, a.y, SUMMON, 6, 0.6); break;
        case 'allyGone': this.burst(a.x, a.y, SUMMON, 4, 0.5); break;
        case 'boom': { const k = d === 'mine' ? DEFEND : d === 'summon' ? SUMMON : EXACT; this.ring(a, b, c, k, 0.28, 6); this.burst(a, b, k, 8, 0.9); break; }
        case 'hurt': this.hurtT = 1; this.quake(11); this.burst(0, 0, '#ff5d3a', 18, 1.2); this.text(0, -50, '-' + a, '#ff5d3a', 30, 0.9); break;
        case 'heal': if (!b || a > 2) this.text(0, -56, '+' + Math.round(a), HP, 22, 0.8); break;
        case 'fever': this.flash = this.calm ? 0.2 : 0.75; this.quake(18); this.ring(0, 0, 760, '#fff', 0.7, 26); this.ring(0, 0, 620, '#ff3d8b', 0.9, 14); this.burst(0, 0, '#f4ff3a', 70, 2.6); break;
        case 'loop': this.flash = this.calm ? 0.15 : 0.3 + a * 0.3; this.ring(0, 0, 720, '#f4ff3a', 0.9, 20); this.burst(0, 0, '#f4ff3a', 30 + a * 50, 2.2); this.quake(6 + a * 10); this.newPage(); break;
        case 'gold': this.burst(a.x, a.y, '#ffd84a', 60, 1.8); this.ring(a.x, a.y, 170, '#ffd84a', 0.5, 9); this.quake(7); break;
        case 'bossBreak': this.ring(a.x, a.y, 240, '#fff', 0.5, 14); this.burst(a.x, a.y, '#fff', 50, 2); this.quake(14); this.text(a.x, a.y - 90, 'BREAK!', '#f4ff3a', 46, 1.3); break;
        case 'shieldHit': this.ring(a.x, a.y, a.r * 1.8, '#9fe8ff', 0.25, 5, a.r); break;
        case 'revive': this.flash = this.calm ? 0.2 : 0.7; this.quake(16); this.ring(0, 0, 640, '#fff', 0.8, 24); this.ring(0, 0, 480, '#ffd84a', 1, 14); this.burst(0, 0, '#ffd84a', 70, 2.4); break;
        case 'evolve': this.flash = this.calm ? 0.15 : 0.5; this.ring(0, 0, 500, '#ffd84a', 0.8, 18); this.burst(0, 0, '#ffd84a', 70, 2.2); break;
        case 'comboMark': this.ring(0, 0, 150, tierColor(a, this.time), 0.4, 8, 30); break;
        case 'boss': this.quake(12); break;
        case 'guard': this.ring(0, 0, 90, '#9fe8ff', 0.3, 5, 34); break;
        case 'down': this.flash = this.calm ? 0.15 : 0.45; this.quake(20); this.ring(0, 0, 700, '#ff5d3a', 0.9, 22); this.burst(0, 0, '#ff5d3a', 80, 2.4); break;
        case 'back': this.ring(0, 0, 420, HP, 0.7, 16); this.burst(0, 0, HP, 50, 2); break;
      }
    }

    // ---- 毎フレーム ----
    draw(w, dt, ui) {
      this.time += dt;
      const g = this.g, t = this.time;
      this.press = Math.max(0, this.press - dt * 11);
      this.shake *= Math.exp(-9 * dt);
      this.flash = Math.max(0, this.flash - dt * 1.9);
      this.hurtT = Math.max(0, this.hurtT - dt * 2);
      const color = tierColor(w ? w.combo : 0, t);

      g.setTransform(1, 0, 0, 1, 0, 0);
      g.drawImage(this.paper, 0, 0);
      const sx = this.shake > 0.3 ? (Math.random() - 0.5) * this.shake : 0, sy = this.shake > 0.3 ? (Math.random() - 0.5) * this.shake : 0;
      g.setTransform(this.px, 0, 0, this.px, (this.cx + sx) * this.dpr, (this.cy + sy) * this.dpr);
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineCap = 'round';
      if (!w) { this.drawFx(dt); return; }
      this.backdrop?.(g, this);

      if (w.state === 'down') { this.drawGems(w, t); this.drawFx(dt); if (!this.mini) this.drawOverlay(w, t); return; } // やられて待っているあいだは、自機も敵もいない
      if (w.fever > 0) this.drawRays(t, Math.min(1, w.fever));
      if (w.weapons.frost) for (const [x, y, r] of w.zones.length ? w.zones : [[0, 0, w.weapon('frost').r * w.s.area]]) {
        g.fillStyle = 'rgba(90,169,255,.09)'; g.strokeStyle = 'rgba(90,169,255,.6)'; g.lineWidth = 2;
        g.setLineDash([10, 9]); g.lineDashOffset = -t * 22;
        g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); g.stroke(); g.setLineDash([]);
      }
      for (const m of w.mines) this.drawMine(m);
      this.drawGems(w, t);
      for (const e of w.enemies) this.drawEnemy(w, e, t);
      this.drawAllies(w, ui, t);
      this.drawTarget(w.target, color, t);
      if (w.prey && !w.prey.dead) { const e = w.prey; g.strokeStyle = EXACT; g.lineWidth = 4; g.setLineDash([14, 8]); g.lineDashOffset = -t * 50; g.beginPath(); g.arc(e.x, e.y, e.r + 16, 0, TAU); g.stroke(); g.setLineDash([]); } // 朱入れ急襲の標的
      if (w.links.length) this.drawLinks(w.links);

      g.globalCompositeOperation = 'lighter';
      for (const b of w.bullets) {
        const c = b.src === 'sentry' ? DEFEND : b.src === 'clone' ? SUMMON : b.crit ? '#ffffff' : w.main ? LINES[w.main].color : '#f4ff3a';
        g.strokeStyle = c; g.globalAlpha = 0.5; g.lineWidth = b.main ? 5 : 3;
        const l = b.src === 'sentry' ? 18 : 40;
        g.beginPath(); g.moveTo(b.x, b.y); g.lineTo(b.x - Math.cos(b.a) * l, b.y - Math.sin(b.a) * l); g.stroke();
        g.globalAlpha = 1;
        if (b.ch && b.ch !== ' ') {
          this.stamp(this.glyphSprite(b.ch, c, b.r > 10 ? b.r * 2.2 : b.main ? 26 : 18), b.x, b.y);
        } else { g.fillStyle = c; g.beginPath(); g.arc(b.x, b.y, 3.5, 0, TAU); g.fill(); }
      }
      g.globalCompositeOperation = 'source-over';
      for (const m of w.missiles) {
        g.strokeStyle = EXACT; g.lineWidth = 3.5; g.beginPath(); g.arc(m.x, m.y, 6.5, 0, TAU); g.stroke();
        if (Math.random() < 0.6) this.parts.push({ x: m.x, y: m.y, vx: -Math.cos(m.a) * 60, vy: -Math.sin(m.a) * 60, life: 0.3, t: 0, color: EXACT, len: 5, w: 3 });
      }
      if (w.weapons.orbit) for (const [x, y, a, i] of w.orbitBlades()) this.drawType(x, y, a, '活字印刷植工組版'[i % 8]);
      if (w.weapons.sentry) for (const d of w.drones) {
        g.save(); g.translate(d.x, d.y); g.rotate(t * 2);
        g.fillStyle = '#17101c'; g.strokeStyle = DEFEND; g.lineWidth = 2.5; this.poly(g, 9, 3); g.fill(); g.stroke(); g.restore();
      }
      this.drawCore(w, ui, color, t);
      this.drawFx(dt);
      this.probe?.(g, w); // デバッグモードの当たり判定
      if (!this.mini) this.drawOverlay(w, t);
    }
    drawLinks(links) { // びりびりゾンビ：仲間どうしの間の電気
      const g = this.g;
      g.globalCompositeOperation = 'lighter';
      for (const [lw, c, al] of [[9, SPEED, 0.35], [2.5, '#fff6d8', 0.95]]) {
        g.strokeStyle = c; g.lineWidth = lw; g.globalAlpha = al; g.beginPath();
        for (const [a, b] of links) {
          g.moveTo(a.x, a.y);
          for (let s = 1; s <= 5; s++) { const u = s / 5, j = s < 5 ? 11 : 0; g.lineTo(a.x + (b.x - a.x) * u + (Math.random() - 0.5) * j * 2, a.y + (b.y - a.y) * u + (Math.random() - 0.5) * j * 2); }
        }
        g.stroke();
      }
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    }
    drawRays(t, k) {
      const g = this.g, n = 26;
      g.save(); g.rotate(this.calm ? 0 : t * 0.25);
      g.globalAlpha = (this.calm ? 0.05 : 0.11) * k;
      for (let i = 0; i < n; i++) {
        g.fillStyle = `hsl(${(i / n) * 360 + t * 120} 100% 60%)`;
        const a = (i / n) * TAU, b = a + TAU / n / 2;
        g.beginPath(); g.moveTo(Math.cos(a) * 60, Math.sin(a) * 60); g.lineTo(Math.cos(a) * 1500, Math.sin(a) * 1500); g.lineTo(Math.cos(b) * 1500, Math.sin(b) * 1500); g.closePath(); g.fill();
      }
      g.restore(); g.globalAlpha = 1;
    }
    drawGems(w, t) {
      const g = this.g;
      g.globalCompositeOperation = 'lighter';
      for (const m of w.gems) {
        if (m.heal) { g.globalCompositeOperation = 'source-over'; this.stamp(this.glyphSprite('♥', HP, 26), m.x, m.y); g.globalCompositeOperation = 'lighter'; continue; }
        const big = m.v >= 3, c = big ? '#9cc8ff' : XP, r = big ? 6.8 : 4.4;
        if (m.spd > 200) { const d = Math.hypot(m.x, m.y) || 1; g.strokeStyle = c; g.globalAlpha = 0.4; g.lineWidth = r; g.beginPath(); g.moveTo(m.x, m.y); g.lineTo(m.x + (m.x / d) * m.spd * 0.035, m.y + (m.y / d) * m.spd * 0.035); g.stroke(); g.globalAlpha = 1; }
        g.fillStyle = c; g.save(); g.translate(m.x, m.y); g.rotate(Math.PI / 4 + t * 3); g.fillRect(-r * 0.75, -r * 0.75, r * 1.5, r * 1.5); g.restore();
      }
      g.globalCompositeOperation = 'source-over';
    }
    drawEnemy(w, e, t) {
      const g = this.g;
      const frame = Math.sin(t * 7 + e.seed * 9) > 0.82 ? 1 : 0;
      const pop = e.age < 0.3 ? e.age / 0.3 : 1, wob = e.kind === 'shot' ? 0 : Math.sin(t * 2.4 + e.seed) * 0.13;
      const rot = e.kind === 'swift' ? Math.atan2(-e.y, -e.x) + Math.PI / 2 : wob;
      this.stamp(this.enemySprite(e, frame, e.flash > 0 && !(e.boss && this.calm)), e.x, e.y, rot, 0.4 + 0.6 * pop, e.kind === 'gold' && e.life < 3 ? 0.5 + 0.5 * Math.sin(t * 20) : pop);
      if (!e.boss && e.r >= 22 && e.hp < e.max) {
        g.fillStyle = 'rgba(0,0,0,.65)'; g.fillRect(e.x - e.r, e.y - e.r - 11, e.r * 2, 4.5);
        g.fillStyle = e.color; g.fillRect(e.x - e.r, e.y - e.r - 11, e.r * 2 * Math.max(0, e.hp / e.max), 4.5);
      }
      if (e.boss) {
        if (e.shield > 0) {
          const n = e.shieldMax;
          for (let i = 0; i < n; i++) {
            const a = -Math.PI / 2 + (i * TAU) / n + t * 0.4;
            g.strokeStyle = i < e.shield ? '#9fe8ff' : 'rgba(159,232,255,.14)'; g.lineWidth = 7;
            g.beginPath(); g.arc(e.x, e.y, e.r + 20, a + 0.05, a + TAU / n - 0.1); g.stroke();
          }
        } else if (e.stun > 0) {
          g.font = `700 22px ${FONT}`; g.fillStyle = '#f4ff3a';
          for (let i = 0; i < 4; i++) g.fillText('★', e.x + Math.cos(t * 4 + (i * TAU) / 4) * e.r, e.y - e.r - 12 + Math.sin(t * 4 + (i * TAU) / 4) * 8);
        }
      }
    }
    drawTarget(e, color, t) {
      if (!e || e.dead) return;
      const g = this.g, r = e.r + 9 + Math.sin(t * 9) * 2;
      g.strokeStyle = color; g.lineWidth = 2.5;
      g.save(); g.translate(e.x, e.y); g.beginPath();
      for (let i = 0; i < 4; i++) { g.rotate(Math.PI / 2); g.moveTo(r, r * 0.5); g.lineTo(r, r); g.lineTo(r * 0.5, r); }
      g.stroke(); g.restore();
    }
    drawMine(m) { // 付箋
      const s = this.sprite('mine', 44, g => {
        g.shadowColor = DEFEND; g.shadowBlur = 9 * this.px;
        g.fillStyle = DEFEND; g.beginPath(); g.moveTo(-12, -12); g.lineTo(12, -12); g.lineTo(12, 5); g.lineTo(5, 12); g.lineTo(-12, 12); g.closePath(); g.fill();
        g.shadowBlur = 0; g.fillStyle = '#bfe0ff'; g.beginPath(); g.moveTo(12, 5); g.lineTo(5, 12); g.lineTo(5, 5); g.closePath(); g.fill();
        g.strokeStyle = '#123a6b'; g.lineWidth = 2; g.beginPath(); g.moveTo(-7, -5); g.lineTo(7, -5); g.moveTo(-7, 1); g.lineTo(3, 1); g.stroke();
      });
      this.stamp(s, m.x, m.y, m.rot, m.t < 0.15 ? 1.6 - m.t * 4 : 1);
    }
    drawType(x, y, a, ch) { // 金属活字
      const s = this.sprite('type' + ch, 52, g => {
        g.shadowColor = SPEED; g.shadowBlur = 12 * this.px;
        g.fillStyle = SPEED; g.beginPath(); g.roundRect(-13, -13, 26, 26, 4); g.fill();
        g.shadowBlur = 0; g.fillStyle = '#241103'; g.font = `700 19px ${FONT}`;
        g.scale(-1, 1); g.fillText(ch, 0, 1); // 活字は鏡文字
      });
      this.stamp(s, x, y, a);
    }
    // 自機：次に打つキーが書かれたキーキャップ
    drawCore(w, ui, color, t) {
      const g = this.g, p = this.press, z = 27;
      const pulse = w.burstReady ? 0.5 + 0.5 * Math.sin(t * 8) : 0;
      g.save();
      g.translate(Math.cos(this.aim) * 47, Math.sin(this.aim) * 47); g.rotate(this.aim);
      g.fillStyle = color; g.beginPath(); g.moveTo(9, 0); g.lineTo(-5, -8); g.lineTo(-5, 8); g.closePath(); g.fill();
      g.restore();
      if (pulse) { g.strokeStyle = '#ff3d8b'; g.globalAlpha = 0.35 + pulse * 0.5; g.lineWidth = 5; g.beginPath(); g.arc(0, 0, 54 + pulse * 7, 0, TAU); g.stroke(); g.globalAlpha = 1; }
      const blink = w.inv > 0 && Math.sin(t * 50) > 0;
      g.fillStyle = blink ? '#ff5d3a' : '#4d4a2a'; // 側面
      g.beginPath(); g.roundRect(-z - 3, -z + 2, z * 2 + 6, z * 2 + 6, 10); g.fill();
      const y = -5 + p * 6;
      g.shadowColor = color; g.shadowBlur = (16 + p * 22) * this.px;
      g.fillStyle = blink ? '#ffb5a5' : color;
      g.beginPath(); g.roundRect(-z, -z + y, z * 2, z * 2 - 3, 8); g.fill();
      g.shadowBlur = 0;
      g.fillStyle = INK;
      const label = ui.key === ' ' ? '␣' : (ui.key || '').toUpperCase();
      g.font = `700 32px ${DISPLAY}`; g.globalAlpha = 1 - (this.veil || 0) * 0.82; g.fillText(label, 0, y + 1); g.globalAlpha = 1; // 暗闇では、次の文字だけが薄くなる
    }
    drawFx(dt) {
      const g = this.g;
      g.globalCompositeOperation = 'lighter';
      for (const r of this.rings) {
        r.t += dt;
        const k = Math.min(1, r.t / r.dur), q = 1 - Math.pow(1 - k, 3);
        g.globalAlpha = (1 - k) * 0.9; g.strokeStyle = r.color; g.lineWidth = r.w * (1 - k * 0.7);
        g.beginPath(); g.arc(r.x, r.y, r.from + (r.r - r.from) * q, 0, TAU); g.stroke();
      }
      for (const b of this.beams) {
        b.t += dt;
        const k = Math.min(1, b.t / 0.32), ww = b.w * (1 - k);
        g.globalAlpha = 1 - k * 0.5;
        const al = g.globalAlpha, from = b.x || b.y ? 16 : 34;
        for (const [m, c, k2] of [[1.5, b.color, 0.4], [0.8, b.color, 1], [0.35, '#fff', 1]]) {
          g.globalAlpha = al * k2; g.strokeStyle = c; g.lineWidth = Math.max(0.1, ww * m);
          g.beginPath(); g.moveTo(b.x + Math.cos(b.a) * from, b.y + Math.sin(b.a) * from); g.lineTo(b.x + Math.cos(b.a) * 1300, b.y + Math.sin(b.a) * 1300); g.stroke();
        }
      }
      for (const b of this.bolts) {
        b.t += dt;
        const k = Math.min(1, b.t / 0.26);
        for (const [lw, c, al] of [[10, SPEED, 0.5], [3, '#fff', 1]]) {
          g.globalAlpha = (1 - k) * al; g.strokeStyle = c; g.lineWidth = lw; g.beginPath();
          b.pts.forEach(([x, y], i) => {
            if (!i) { g.moveTo(x, y); return; }
            const [px, py] = b.pts[i - 1];
            for (let s = 1; s <= 4; s++) { const u = s / 4, j = s < 4 ? 15 : 0; g.lineTo(px + (x - px) * u + (Math.random() - 0.5) * j * 2, py + (y - py) * u + (Math.random() - 0.5) * j * 2); }
          });
          g.stroke();
        }
      }
      for (const m of this.marks) { // 朱筆：線を引いて丸をつける
        m.t += dt;
        const k = Math.min(1, m.t / 0.5), q = Math.min(1, m.t / 0.16);
        g.globalAlpha = 1 - k * k; g.strokeStyle = EXACT;
        g.lineWidth = 5 * (1 - k); g.beginPath(); g.moveTo(0, 0); g.lineTo(m.x, m.y); g.stroke();
        g.lineWidth = 6; g.beginPath(); g.arc(m.x, m.y, m.r, -2, -2 + TAU * 1.08 * q); g.stroke();
        if (m.full) for (let i = 0; i < 6; i++) { const a = (i * TAU) / 6; g.beginPath(); g.arc(m.x + Math.cos(a) * m.r * 1.25, m.y + Math.sin(a) * m.r * 1.25, m.r * 0.55, a - 1.4, a + 1.4 * (q * 2 - 1)); g.stroke(); }
      }
      for (const p of this.parts) {
        p.t += dt;
        const f = Math.exp(-3.2 * dt);
        p.vx *= f; p.vy *= f; p.x += p.vx * dt; p.y += p.vy * dt;
        const k = 1 - p.t / p.life;
        if (k <= 0) continue;
        const v = Math.hypot(p.vx, p.vy) || 1;
        g.globalAlpha = k; g.strokeStyle = p.color; g.lineWidth = p.w * k + 0.4;
        g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x - (p.vx / v) * p.len, p.y - (p.vy / v) * p.len); g.stroke();
      }
      g.globalCompositeOperation = 'source-over';
      for (const o of this.texts) {
        o.t += dt;
        if (!this.textK) continue;
        const k = o.t / o.dur;
        if (k >= 1) continue;
        const z = o.size * this.textK * (o.t < 0.09 ? 1.5 - (o.t / 0.09) * 0.5 : 1), y = o.y - o.rise * (1 - Math.pow(1 - k, 2));
        g.globalAlpha = k > 0.6 ? (1 - k) / 0.4 : 1;
        g.font = `700 ${z}px ${DISPLAY}`;
        g.lineWidth = 4; g.strokeStyle = 'rgba(8,6,12,.85)'; g.strokeText(o.str, o.x, y);
        g.fillStyle = o.color; g.fillText(o.str, o.x, y);
      }
      g.globalAlpha = 1;
      this.rings = this.rings.filter(r => r.t < r.dur);
      this.beams = this.beams.filter(b => b.t < 0.32);
      this.bolts = this.bolts.filter(b => b.t < 0.26);
      this.marks = this.marks.filter(m => m.t < 0.5);
      this.parts = this.parts.filter(p => p.t < p.life);
      this.texts = this.texts.filter(o => o.t < o.dur);
    }
    drawOverlay(w, t) {
      const g = this.g, W = this.cv.width, H = this.cv.height;
      g.setTransform(1, 0, 0, 1, 0, 0);
      const low = w.hp / w.maxHp < 0.3 ? 0.35 + 0.15 * Math.sin(t * 6) : 0;
      const red = Math.max(low, this.hurtT * (this.calm ? 0.35 : 0.7));
      if (red > 0.01) {
        const v = g.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, W * 0.62);
        v.addColorStop(0, 'rgba(255,40,20,0)'); v.addColorStop(1, `rgba(255,40,20,${red})`);
        g.fillStyle = v; g.fillRect(0, 0, W, H);
      }
      if (this.flash > 0.01) { g.fillStyle = `rgba(255,252,225,${this.flash})`; g.fillRect(0, 0, W, H); }
    }
  }

  Object.assign(Dopa, { Renderer, tierColor, tierIndex });
})();
