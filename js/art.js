// 対戦に出てくる2匹の絵。オウム（アナウンサー）と、金のトラ。どちらも半径およそ100の大きさで、(0, 0) を中心に描く。
(() => {
  'use strict';
  const Dopa = (globalThis.Dopa ??= {});
  const TAU = Math.PI * 2, INK = '#0b0a10';
  const shape = (g, d, fill, stroke = INK, w = 6) => { const p = new Path2D(d); if (fill) { g.fillStyle = fill; g.fill(p); } if (stroke) { g.strokeStyle = stroke; g.lineWidth = w; g.stroke(p); } };

  // talk: くちばしの開き（0〜1）。mood: plain / lie（うそつきの目）/ glee（うれしい）
  function parrot(g, t, { talk = 0, mood = 'plain' } = {}) {
    g.save(); g.lineJoin = g.lineCap = 'round';
    g.translate(0, Math.sin(t * 2.2) * 2 - talk * 4); g.rotate(Math.sin(t * 1.3) * 0.04 + talk * 0.05);
    // 冠羽：しゃべると立つ
    for (const [a, len, c] of [[-0.75, 46, '#ff9a2e'], [-0.35, 60, '#f4ff3a'], [0.08, 54, '#ff9a2e']]) {
      g.save(); g.translate(-12, -52); g.rotate(a + talk * 0.22 - 0.1); shape(g, `M-9 4 C-16 -${len * 0.5} -6 -${len} 6 -${len + 8} C14 -${len * 0.6} 12 -10 9 4 Z`, c, INK, 5); g.restore();
    }
    shape(g, 'M-46 104 C-74 60 -74 -8 -44 -42 C-18 -70 30 -68 50 -36 C70 -4 58 60 52 104 Z', mood === 'lie' ? '#b77bff' : '#3dffa2'); // 体
    shape(g, 'M-14 104 C-28 66 -14 34 14 30 C42 34 50 70 46 104 Z', '#f4ff3a', null); // 胸
    shape(g, 'M-58 96 C-84 60 -70 22 -48 16 C-30 34 -26 70 -36 100 Z', mood === 'lie' ? '#7d4bd1' : '#12b877', INK, 5); // 羽
    shape(g, 'M-2 -50 C30 -62 56 -36 52 -8 C44 18 8 20 -8 2 C-20 -14 -18 -42 -2 -50 Z', '#f5f2ea', INK, 5); // 顔の白い部分
    // 目
    if (mood === 'lie') { g.strokeStyle = INK; g.lineWidth = 4; g.beginPath(); for (let i = 0; i < 40; i++) { const a = i * 0.36 + t * 5, r = i * 0.34; g.lineTo(14 + Math.cos(a) * r, -24 + Math.sin(a) * r); } g.stroke(); }
    else if (mood === 'glee' || t % 3.7 < 0.13) { g.strokeStyle = INK; g.lineWidth = 6; g.beginPath(); g.arc(14, -18, 10, Math.PI * 1.1, Math.PI * 1.9); g.stroke(); }
    else { g.fillStyle = INK; g.beginPath(); g.arc(14, -24, 10.5, 0, TAU); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.arc(17.5, -28, 3.8, 0, TAU); g.fill(); }
    g.fillStyle = '#ff3d8b'; g.globalAlpha = 0.75; g.beginPath(); g.ellipse(2, -1, 9, 6, 0, 0, TAU); g.fill(); g.globalAlpha = 1;
    // くちばし：上は大きなかぎ形、下はしゃべると開く
    g.save(); g.translate(40, 2); g.rotate(talk * 0.5); shape(g, 'M-4 0 C10 4 22 6 30 4 C24 22 6 26 -6 14 Z', '#c9542d', INK, 5); g.restore();
    g.save(); g.translate(38, -26); g.rotate(-talk * 0.16); shape(g, 'M-2 0 C26 -14 62 4 58 48 C50 32 34 28 0 28 Z', '#ff7a3c', INK, 6); g.fillStyle = 'rgba(255,255,255,.5)'; g.beginPath(); g.ellipse(26, 5, 11, 4, 0.35, 0, TAU); g.fill(); g.restore();
    // ヘッドセット
    g.strokeStyle = '#4d4759'; g.lineWidth = 8; g.beginPath(); g.arc(-6, -22, 47, Math.PI * 1.02, Math.PI * 1.62); g.stroke();
    shape(g, 'M-66 -34 h20 a6 6 0 0 1 6 6 v22 a6 6 0 0 1 -6 6 h-20 a8 8 0 0 1 -8 -8 v-18 a8 8 0 0 1 8 -8 Z', '#f5f2ea', INK, 5);
    g.strokeStyle = '#4d4759'; g.lineWidth = 5; g.beginPath(); g.moveTo(-54, 2); g.quadraticCurveTo(-30, 44, 30, 40); g.stroke();
    g.fillStyle = '#ff3d8b'; g.strokeStyle = INK; g.lineWidth = 4; g.beginPath(); g.arc(38, 39, 8.5, 0, TAU); g.fill(); g.stroke();
    g.restore();
  }

  // 金のトラの顔。open: 口の開き（0〜1）、close: まぶた（0〜1）。左右は鏡写し
  function tiger(g, t, { open = 0, close = 0.45 } = {}) {
    const both = f => { for (const s of [1, -1]) { g.save(); g.scale(s, 1); f(s); g.restore(); } };
    const gold = g.createLinearGradient(0, -100, 0, 100); gold.addColorStop(0, '#fff3a6'); gold.addColorStop(0.35, '#ffd23a'); gold.addColorStop(1, '#c97a08');
    const pale = '#fff6cf', dark = '#3a1c02';
    g.save(); g.lineJoin = g.lineCap = 'round';
    both(() => { shape(g, 'M38 -66 C42 -100 74 -108 88 -88 C98 -70 90 -48 76 -38 Z', gold, dark, 4); shape(g, 'M54 -68 C58 -86 74 -90 80 -78 C84 -68 78 -56 70 -50 Z', '#8a4a06', null); }); // 耳
    shape(g, 'M0 -84 C42 -86 74 -60 84 -22 C92 -8 98 4 104 24 C92 24 92 30 94 48 C82 44 78 50 76 66 C50 94 24 100 0 100 C-24 100 -50 94 -76 66 C-78 50 -82 44 -94 48 C-92 30 -92 24 -104 24 C-98 4 -92 -8 -84 -22 C-74 -60 -42 -86 0 -84 Z', gold, dark, 4.5); // 顔の輪かく（ほおの毛）
    both(() => {
      shape(g, 'M18 -30 C30 -46 56 -44 64 -28 C54 -20 30 -18 18 -30 Z', pale, null); // 目の上の白
      for (const d of ['M98 18 L66 12 L70 22 Z', 'M94 42 L62 30 L64 41 Z', 'M80 62 L54 46 L54 58 Z', 'M82 -26 L58 -14 L64 -6 Z', 'M62 -62 L46 -44 L56 -42 Z']) shape(g, d, dark, dark, 2.5); // しま
    });
    // 額の「王」の字のしま
    for (const [y, w] of [[-72, 17], [-60, 24], [-48, 17]]) shape(g, `M${-w} ${y} Q0 ${y + 6} ${w} ${y} L${w - 4} ${y + 5} Q0 ${y + 11} ${-w + 4} ${y + 5} Z`, dark, dark, 1.5);
    shape(g, 'M-3 -74 L3 -74 L4 -42 L-4 -42 Z', dark, dark, 1.5);
    // 目：半分とじた、おだやかな目
    both(() => {
      g.save(); const eye = new Path2D('M16 -8 C26 -26 48 -26 58 -12 C48 0 28 4 16 -8 Z'); g.fillStyle = '#fffbe6'; g.fill(eye); g.save(); g.clip(eye);
      g.fillStyle = '#e8930c'; g.beginPath(); g.arc(37, -11, 12.5, 0, TAU); g.fill(); g.fillStyle = INK; g.beginPath(); g.arc(37, -11, 6, 0, TAU); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.arc(41, -16, 3.4, 0, TAU); g.fill();
      g.fillStyle = '#e0a01c'; g.fillRect(8, -30, 60, 4 + 24 * close); g.restore();
      g.strokeStyle = dark; g.lineWidth = 4; g.stroke(eye); g.lineWidth = 4.5; g.beginPath(); g.moveTo(14, -27 + 24 * close); g.quadraticCurveTo(38, -33 + 24 * close, 60, -25 + 24 * close); g.stroke(); g.restore();
    });
    // 鼻筋と口もと
    both(() => shape(g, 'M0 34 C10 24 42 28 44 48 C44 68 18 72 0 60 Z', pale, dark, 3.5));
    if (open > 0.02) { shape(g, `M-22 60 C-14 ${66 + open * 4} 14 ${66 + open * 4} 22 60 C20 ${72 + open * 22} -20 ${72 + open * 22} -22 60 Z`, '#5e0f12', dark, 3.5); both(() => shape(g, `M13 63 L19 61 L16 ${66 + open * 11} Z`, '#fffbe6', dark, 1.5)); }
    both(() => { g.strokeStyle = dark; g.lineWidth = 3.5; g.beginPath(); g.moveTo(0, 46); g.lineTo(0, 57); g.quadraticCurveTo(12, 68, 25, 59); g.stroke(); g.fillStyle = dark; for (const [x, y] of [[20, 44], [28, 50], [32, 41]]) { g.beginPath(); g.arc(x, y, 1.9, 0, TAU); g.fill(); } g.strokeStyle = '#fffbe6'; g.lineWidth = 1.8; for (const [y, b] of [[40, -6], [48, 2], [56, 12]]) { g.beginPath(); g.moveTo(40, y); g.quadraticCurveTo(78, y + b * 0.4, 112, y + b); g.stroke(); } });
    shape(g, 'M-15 24 C-8 18 8 18 15 24 C14 36 6 42 0 46 C-6 42 -14 36 -15 24 Z', '#d4573a', dark, 3.5);
    g.restore();
  }

  // トラの後ろの光背。r: 広がり（0〜1）
  function halo(g, t, r = 1, calm = false) {
    g.save(); g.rotate(calm ? 0 : t * 0.07);
    for (let i = 0; i < 36; i++) { const a = (i / 36) * TAU, l = (i % 2 ? 210 : 290) * r; g.fillStyle = i % 2 ? 'rgba(255,226,120,.17)' : 'rgba(255,200,50,.22)'; g.beginPath(); g.moveTo(Math.cos(a - 0.05) * 90, Math.sin(a - 0.05) * 90); g.lineTo(Math.cos(a) * l, Math.sin(a) * l); g.lineTo(Math.cos(a + 0.05) * 90, Math.sin(a + 0.05) * 90); g.fill(); }
    g.restore();
    for (const [rr, w, al] of [[126, 5, 0.75], [142, 2, 0.5], [172, 1.5, 0.3]]) { g.strokeStyle = `rgba(255,222,110,${al})`; g.lineWidth = w; g.beginPath(); g.arc(0, 0, rr * r, 0, TAU); g.stroke(); }
  }

  Dopa.Art = { parrot, tiger, halo };
})();
