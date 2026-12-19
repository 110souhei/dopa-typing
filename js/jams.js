// 受けた妨害の見せ方。酩酊（ゆがみ）、暗闇、金のトラ。夢見がちと嘘八百は、カードとオウムの側で扱う。
(() => {
  'use strict';
  const Dopa = (globalThis.Dopa ??= {});
  const { JAMS, Art, UI: { $, el, pulse } } = Dopa;
  const ease = k => { const v = Math.min(1, Math.max(0, k)); return v * v * (3 - 2 * v); };

  // トラの言葉：[出る時刻, 文]。n は、ここまでに打った数
  const WORDS = [
    [1.2, () => 'お前の努力を、ずっと見ていたぞ。'],
    [5, n => `${n.toLocaleString('ja-JP')}打。よくぞ、ここまで打ちつづけた。`],
    [8.6, () => '指も、心も、さぞ疲れたことだろう。'],
    [11.8, () => 'もう十分だ。お前は、本当によく頑張った。'],
    [15.2, () => 'さあ、降参ボタンを押して、楽になるがよい。'],
  ];

  class Jams {
    constructor({ keys, giveUp }) {
      this.keys = keys; this.on = {}; this.t = 0; this.copy = document.createElement('canvas');
      $('#tiger button').onclick = giveUp;
      this.clear();
    }
    clear() { this.on = {}; this.word = -1; $('#tiger').hidden = true; document.body.classList.remove('drunk', 'dark'); }
    // k は強さ（0〜1）。かかっている最中に重なったら、強いほうで続く
    add(id, k) {
      const old = this.on[id];
      this.on[id] = { t: 0, sec: JAMS[id].sec, k: Math.max(k, old?.k || 0) };
      if (id === 'tiger') { this.word = -1; Dopa.Audio.tiger(JAMS.tiger.sec); }
    }
    get wild() { return !!this.on.lies; }
    // いまの効き目。出はじめと終わりは、なめらかに変わる
    power(id) { const j = this.on[id]; return j ? j.k * ease(j.t / 0.8) * ease((j.sec - j.t) / 1.2) : 0; }
    tick(dt, R) {
      this.t += dt;
      for (const id in this.on) if ((this.on[id].t += dt) >= this.on[id].sec) { delete this.on[id]; if (id === 'tiger') $('#tiger').hidden = true; }
      const calm = R.calm ? 0.45 : 1, drunk = this.power('drunk') * calm, dark = this.power('dark'), t = this.t, css = document.documentElement.style;
      document.body.classList.toggle('drunk', drunk > 0.01); document.body.classList.toggle('dark', dark > 0.01);
      if (drunk > 0.01) { css.setProperty('--sway', drunk.toFixed(3)); css.setProperty('--roll', `${(Math.sin(t * 1.3) * 5.5 * drunk).toFixed(2)}deg`); css.setProperty('--skew', `${(Math.sin(t * 0.9 + 1) * 13 * drunk).toFixed(2)}deg`); css.setProperty('--drift', `${(Math.sin(t * 0.7) * 34 * drunk).toFixed(1)}px`); }
      if (dark > 0.01) css.setProperty('--gloom', dark.toFixed(3));
      const tiger = this.on.tiger;
      if (tiger) {
        const i = WORDS.findLastIndex(w => tiger.t >= w[0]);
        if (i !== this.word && i >= 0) { this.word = i; $('#tiger').hidden = false; $('#tiger p').textContent = WORDS[i][1](this.keys()); $('#tiger button').hidden = i < WORDS.length - 1; pulse($('#tiger'), 'speak'); }
      }
      R.backdrop = tiger ? (g, r) => this.drawTiger(g, r, tiger) : null;
    }
    // 床と敵のあいだに描く
    drawTiger(g, R, j) {
      const t = this.t, k = ease(j.t / 1.8) * ease((j.sec - j.t) / 1.6), word = WORDS[this.word], since = word ? j.t - word[0] : 9;
      const talk = since < 2.1 ? Math.abs(Math.sin(since * 9)) * 0.85 : 0, z = 3.1 * (0.9 + 0.1 * k);
      g.save(); g.globalAlpha = k;
      const glow = g.createRadialGradient(0, 0, 40, 0, 0, 760); glow.addColorStop(0, 'rgba(255,205,70,.5)'); glow.addColorStop(0.5, 'rgba(255,170,20,.17)'); glow.addColorStop(1, 'rgba(255,170,20,0)');
      g.fillStyle = glow; g.fillRect(-1200, -900, 2400, 1800);
      g.translate(0, (1 - k) * 330 + Math.sin(t * 0.8) * 9); g.scale(z, z);
      Art.halo(g, t, 0.8 + 0.2 * k, R.calm);
      g.globalAlpha = 0.62 * k; Art.tiger(g, t, { open: talk, close: 0.5 + 0.12 * Math.sin(t * 0.9) });
      g.restore();
      g.globalAlpha = 1;
      if (!R.calm) for (let i = 0; i < 22; i++) { const a = i * 2.4, y = 420 - ((t * (40 + (i % 5) * 16) + i * 97) % 900); g.globalAlpha = k * 0.8 * Math.abs(Math.sin(t * 2 + i)); g.fillStyle = '#ffe98a'; const x = Math.sin(a * 3 + t * 0.4) * 560, s = 2 + (i % 3) * 1.6; g.beginPath(); g.moveTo(x, y - s * 2.4); g.lineTo(x + s * 0.7, y); g.lineTo(x, y + s * 2.4); g.lineTo(x - s * 0.7, y); g.fill(); }
      g.globalAlpha = 1;
    }
    // 描き終わったゲーム画面に、かぶせる
    paint(R) {
      const g = R.g, W = R.cv.width, H = R.cv.height, t = this.t, dark = this.power('dark'), drunk = this.power('drunk') * (R.calm ? 0.45 : 1);
      if (drunk > 0.01) {
        const c = this.copy;
        if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
        const x = c.getContext('2d'); x.globalAlpha = 1; x.drawImage(R.cv, 0, 0);
        g.setTransform(1, 0, 0, 1, 0, 0);
        const a = 62 * drunk * R.px, step = Math.max(4, Math.round(5 * R.dpr)), z = 1 + (a * 2.4) / W;
        for (let y = 0; y < H; y += step) { const dx = Math.sin(y / (74 * R.px) + t * 2.1) * a + Math.sin(y / (31 * R.px) - t * 3.2) * a * 0.3, dy = Math.sin(y / (120 * R.px) + t * 1.4) * a * 0.5; g.drawImage(c, 0, Math.max(0, Math.min(H - step, y + dy)), W, step, (W - W * z) / 2 + dx, y, W * z, step + 1); }
        g.globalAlpha = 0.3 * drunk; g.drawImage(c, Math.sin(t * 1.7) * a * 0.8, Math.cos(t * 1.2) * a * 0.5, W, H); g.globalAlpha = 1; // 二重に見える
      }
      if (dark > 0.01) {
        const cx = R.cx * R.dpr, cy = R.cy * R.dpr, r = (400 - 275 * dark) * R.px * (1 + 0.03 * Math.sin(t * 5));
        g.setTransform(1, 0, 0, 1, 0, 0);
        const v = g.createRadialGradient(cx, cy, r * 0.45, cx, cy, r); v.addColorStop(0, 'rgba(3,2,6,0)'); v.addColorStop(1, `rgba(3,2,6,${Math.min(0.97, dark * 1.6)})`);
        g.fillStyle = v; g.fillRect(0, 0, W, H);
      }
    }
  }

  Dopa.Jams = Jams;
})();
