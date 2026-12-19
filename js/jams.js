// 受けた妨害の見せ方。酩酊（ゆがみ）、暗闇（次の文字が墨にまぎれる）、線対称と点対称（画面の反転）、嘘八百、金のトラ、夢見がち。
(() => {
  'use strict';
  const Dopa = (globalThis.Dopa ??= {});
  const { JAMS, Art, UI: { $, $$, el, pulse } } = Dopa;
  const ease = k => { const v = Math.min(1, Math.max(0, k)); return v * v * (3 - 2 * v); };

  // トラの言葉：[出る時刻, 文, 手順]。n は、ここまでに打った数。手順は 1〜3 ならその番を光らせ、4 なら全部を見せる
  const WORDS = [
    [1.2, () => 'お前の努力を、ずっと見ていたぞ。'],
    [5.5, n => `${n.toLocaleString('ja-JP')}打。よくぞ、ここまで打ちつづけた。`],
    [10, () => '指も、心も、さぞ疲れたことだろう。'],
    [14, () => 'もう十分だ。楽になる方法を教えよう。', 4],
    [18, () => 'まず、キーボードの左上にある Esc キーを押すのだ。', 1],
    [22.5, () => 'するとメニューがひらく。「降参する」を選ぶがよい。', 2],
    [27, () => 'もう一度だけ押して、たしかめる。それで終わりだ。', 3],
    [31, () => 'たった3つだ。こわくはない。', 4],
    [35, () => '…まだ打っているのか。けなげなことよ。'],
    [39, () => 'よいか、もう一度言うぞ。左上の Esc キーだ。', 1],
    [43, () => 'そして「降参する」。ここまで来れば、もうすぐだ。', 2],
    [47, () => '迷わず、もう一度。だれも、お前を責めはしない。', 3],
    [51, () => 'Esc、「降参する」、もう一度。さあ、楽になるがよい。', 4],
    [56.5, () => '…そうか、まだ戦うか。ならば、見届けよう。'],
  ];
  // 嘘八百のあいだに出る、うその知らせ
  const FIBS = [['のこり10秒！', '急いで！'], ['終了！', 'おつかれさまでした'], ['ボス接近', '盾が20枚あるらしい'], ['優勝！', 'キミが1位に決まりました'], ['大当たり！', '宝箱が5つ届きました'], ['降参しました', 'また遊んでね'], ['IMEがオンです', 'ほんとうはオフです'], ['文章が変わります', '3、2、1…'], ['5人倒した！', '気のせいかもしれない']];

  class Jams {
    constructor({ keys }) { this.keys = keys; this.t = 0; this.copy = document.createElement('canvas'); this.clear(); }
    clear() {
      this.on = {}; this.word = -1; this.dreaming = 0; $('#tiger').hidden = true;
      document.body.classList.remove('drunk', 'dark', 'warp', 'holy'); Dopa.Audio.hush();
      const R = Dopa.Game?.R;
      if (R) { R.backdrop = null; R.veil = 0; }
    }
    // k は強さ（0〜1）。酩酊と暗闇だけに効く
    add(id, k = 1) {
      const J = JAMS[id], old = this.on[id], left = old ? old.sec - old.t : 0;
      if (J.uses) { this.dreaming = Math.min(4, this.dreaming + J.uses); return; } // 時間ではなく、アイテム選びの回数で終わる
      if (!/^(drunk|dark)$/.test(id)) k = 1;
      if (left > 1.2 && id !== 'tiger') { old.k = Math.max(k, old.k); old.sec = old.t + Math.min(left + J.sec, J.sec * 2); return; } // 重なったら、強いほうで、長く続く
      this.on[id] = { t: id === 'tiger' ? 0 : (left / 1.2) * 0.8, sec: J.sec, k }; // 消えかけていたら、その濃さから始める
      if (id === 'tiger') { this.word = -1; this.songT = 0; }
      if (id === 'lies') this.fibT = 4;
    }
    remove(id) {
      if (id === 'dream') this.dreaming = 0;
      delete this.on[id];
      if (id === 'tiger') { this.word = -1; $('#tiger').hidden = true; }
    }
    // 夢見がち：カードの表示を、別のカードにすりかえる。かかっていなければ null
    dream(offer, world) {
      if (!this.dreaming) return null;
      this.dreaming--;
      const lies = world.deck(12).filter(c => !offer.some(o => o.id === c.id)), swap = offer.map(() => Math.random() < 0.75);
      swap[(Math.random() * swap.length) | 0] = true; // 1枚は必ずうそ
      return offer.map((c, i) => (swap[i] && lies.length ? lies.pop() : c));
    }
    get wild() { return !!this.on.lies; }
    // いまの効き目。出はじめと終わりは、なめらかに変わる
    power(id) { const j = this.on[id]; return j ? j.k * ease(j.t / 0.8) * ease((j.sec - j.t) / 1.2) : 0; }
    tick(dt, R) {
      this.t += dt;
      for (const id in this.on) if ((this.on[id].t += dt) >= this.on[id].sec) this.remove(id);
      const drunk = this.power('drunk') * (R.calm ? 0.45 : 1), dark = this.power('dark'), [flip, turn] = ['flip', 'turn'].map(id => (R.calm ? +!!this.on[id] : this.power(id))), tiger = this.on.tiger, t = this.t;
      const css = document.documentElement.style, body = document.body.classList, warp = flip + turn > 0.001;
      body.toggle('drunk', drunk > 0.01); body.toggle('dark', dark > 0.01); body.toggle('warp', warp); body.toggle('holy', !!tiger);
      if (drunk > 0.01) { css.setProperty('--sway', drunk.toFixed(3)); css.setProperty('--roll', `${(Math.sin(t * 1.3) * 8 * drunk).toFixed(2)}deg`); css.setProperty('--skew', `${(Math.sin(t * 0.9 + 1) * 18 * drunk).toFixed(2)}deg`); css.setProperty('--drift', `${(Math.sin(t * 0.7) * 60 * drunk).toFixed(1)}px`); }
      if (dark > 0.01) css.setProperty('--gloom', dark.toFixed(3));
      if (warp) { css.setProperty('--mx', Math.cos(flip * Math.PI).toFixed(4)); css.setProperty('--rot', `${(turn * 180).toFixed(2)}deg`); }
      R.veil = dark;
      if (this.wild && (this.fibT -= dt) <= 0 && Dopa.Game.screen === 'play') { this.fibT = 6 + Math.random() * 3; Dopa.Game.banner(...FIBS[(Math.random() * FIBS.length) | 0]); }
      if (tiger) this.preach(dt, tiger);
      R.backdrop = tiger ? (g, r) => this.drawTiger(g, r, tiger) : null;
    }
    // トラの話を進める
    preach(dt, j) {
      if ((this.songT -= dt) <= 0) { this.songT = 20; if (j.sec - j.t > 5) Dopa.Audio.tiger(Math.min(21, j.sec - j.t)); }
      $('#tiger').classList.toggle('wait', Dopa.Game.announcing()); // 大きな知らせと重なるあいだは、言葉を引っこめる
      const i = WORDS.findLastIndex(w => j.t >= w[0]);
      if (i === this.word || i < 0) return;
      this.word = i;
      const [, text, step = 0] = WORDS[i];
      $('#tiger').hidden = false; $('#tiger p').textContent = text(this.keys());
      $('#tiger ol').classList.toggle('on', step > 0); $$('#tiger li').forEach((n, k) => n.classList.toggle('now', k === step - 1));
      pulse($('#tiger'), 'speak');
    }
    // 床と敵のあいだに描く
    drawTiger(g, R, j) {
      const t = this.t, k = ease(j.t / 1.8) * ease((j.sec - j.t) / 1.6), word = WORDS[this.word], since = word ? j.t - word[0] : 9;
      const talk = since < 2.6 ? Math.abs(Math.sin(since * 9)) * 0.85 : 0, z = 3.1 * (0.9 + 0.1 * k);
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
      const g = R.g, W = R.cv.width, H = R.cv.height, t = this.t, drunk = this.power('drunk') * (R.calm ? 0.45 : 1);
      if (drunk < 0.01) return;
      const c = this.copy;
      if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
      const x = c.getContext('2d'); x.globalAlpha = 1; x.drawImage(R.cv, 0, 0);
      g.setTransform(1, 0, 0, 1, 0, 0);
      const a = 84 * drunk * R.px, step = Math.max(4, Math.round(5 * R.dpr)), z = 1 + (a * 2.4) / W;
      for (let y = 0; y < H; y += step) { const dx = Math.sin(y / (74 * R.px) + t * 2.1) * a + Math.sin(y / (31 * R.px) - t * 3.2) * a * 0.3, dy = Math.sin(y / (120 * R.px) + t * 1.4) * a * 0.5; g.drawImage(c, 0, Math.max(0, Math.min(H - step, y + dy)), W, step, (W - W * z) / 2 + dx, y, W * z, step + 1); }
      g.globalAlpha = 0.36 * drunk; g.drawImage(c, Math.sin(t * 1.7) * a * 0.9, Math.cos(t * 1.2) * a * 0.6, W, H); g.globalAlpha = 1; // 二重に見える
    }
  }

  Dopa.Jams = Jams;
})();
