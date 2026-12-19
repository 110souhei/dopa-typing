// 効果音とBGM。すべて WebAudio で合成する（音声ファイルなし）。
// 打鍵音は BGM と同じ音階で上がっていくので、打つほど曲に聞こえる。
(() => {
  'use strict';
  const Dopa = (globalThis.Dopa ??= {});

  const BPM = 132, STEP = 60 / BPM / 4; // 16分音符
  const PENTA = [0, 3, 5, 7, 10];       // マイナーペンタトニック
  const ROOTS = [45, 41, 48, 43];       // Am → F → C → G（MIDI番号）
  const hz = m => 440 * Math.pow(2, (m - 69) / 12);

  let ctx = null, master, seBus, bgmBus, bgmFilter, noiseBuf, shaper;
  const vol = { se: 0.7, bgm: 0.5 };
  const last = {}; // 音ごとの連打間引き
  let timer = null, nextT = 0, step = 0, energy = 0, fever = false, duckT = 0;

  function init() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return;
    ctx = new AC({ latencyHint: 'interactive' });
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 5; comp.attack.value = 0.003; comp.release.value = 0.16;
    master = ctx.createGain(); master.gain.value = 0.8;
    master.connect(comp); comp.connect(ctx.destination);
    seBus = ctx.createGain(); seBus.connect(master);
    bgmBus = ctx.createGain();
    bgmFilter = ctx.createBiquadFilter(); bgmFilter.type = 'lowpass'; bgmFilter.frequency.value = 900; bgmFilter.Q.value = 0.8;
    bgmBus.connect(bgmFilter); bgmFilter.connect(master);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    shaper = ctx.createWaveShaper();
    shaper.curve = Float32Array.from({ length: 257 }, (_, i) => Math.tanh(((i - 128) / 128) * 2.5));
    shaper.connect(seBus);
    setVolume(vol);
  }
  function setVolume(v) {
    Object.assign(vol, v);
    if (!ctx) return;
    seBus.gain.value = vol.se * vol.se;
    bgmBus.gain.value = vol.bgm * vol.bgm;
  }

  const gate = (name, gap) => {
    if (!ctx || ctx.state !== 'running') return false;
    const t = ctx.currentTime;
    if (t - (last[name] ?? -9) < gap) return false;
    last[name] = t;
    return true;
  };
  function tone(f, dur, { type = 'triangle', g = 0.2, at = 0, to = null, bus = seBus, attack = 0.002 } = {}) {
    const t = ctx.currentTime + at, o = ctx.createOscillator(), a = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    a.gain.setValueAtTime(0, t);
    a.gain.linearRampToValueAtTime(g, t + attack);
    a.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(a); a.connect(bus); o.start(t); o.stop(t + dur + 0.02);
  }
  function noise(dur, { g = 0.2, at = 0, f = 2000, to = null, q = 0.7, type = 'bandpass', bus = seBus } = {}) {
    const t = ctx.currentTime + at, s = ctx.createBufferSource(), b = ctx.createBiquadFilter(), a = ctx.createGain();
    s.buffer = noiseBuf; s.loop = true;
    b.type = type; b.Q.value = q; b.frequency.setValueAtTime(f, t);
    if (to) b.frequency.exponentialRampToValueAtTime(to, t + dur);
    a.gain.setValueAtTime(g, t); a.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(b); b.connect(a); a.connect(bus);
    s.start(t, Math.random() * 0.8); s.stop(t + dur + 0.02);
  }
  const scale = (n, base = 69) => hz(base + PENTA[((n % 5) + 5) % 5] + 12 * Math.floor(n / 5));

  const sfx = {
    // n: 文節の中で何打目か。音程がのぼっていく
    key(n, combo) {
      if (!gate('key', 0.012)) return;
      noise(0.022, { g: 0.22, f: 3800, q: 1.2 });
      tone(scale(Math.min(n, 12)), 0.11, { g: 0.13 + Math.min(combo, 200) / 3000, type: combo >= 100 ? 'square' : 'triangle' });
      if (combo >= 50) tone(scale(Math.min(n, 12)) * 2, 0.07, { g: 0.04, type: 'sine' });
    },
    phrase(perfect) {
      if (!gate('phrase', 0.05)) return;
      const r = ROOTS[chord()] + 24;
      (perfect ? [0, 7, 12, 16] : [0, 7]).forEach((s, i) => tone(hz(r + s), 0.26, { g: 0.09, at: i * 0.022, type: 'triangle' }));
      noise(0.16, { g: 0.1, f: 5200, to: 1400 });
    },
    miss() { if (gate('miss', 0.04)) { tone(150, 0.13, { type: 'sawtooth', g: 0.16, to: 70 }); noise(0.07, { g: 0.16, f: 420 }); } },
    guard() { if (gate('guard', 0.05)) { tone(880, 0.12, { type: 'sine', g: 0.16, to: 1320 }); } },
    kill(chain) {
      if (!gate('kill', 0.028)) return;
      noise(0.11, { g: 0.2, f: 1500 + Math.random() * 900, to: 320, q: 0.9 });
      tone(210 + Math.min(chain, 14) * 26, 0.1, { type: 'square', g: 0.06, to: 60 });
    },
    gem(n) { if (gate('gem', 0.03)) { gemStep = ctx.currentTime - gemAt < 0.5 ? Math.min(gemStep + 1, 14) : 0; gemAt = ctx.currentTime; tone(scale(gemStep, 81), 0.08, { type: 'sine', g: 0.07 }); } },
    nova() { if (gate('nova', 0.08)) { tone(140, 0.32, { type: 'sine', g: 0.3, to: 44 }); noise(0.24, { g: 0.1, f: 700, to: 200 }); } },
    bolt() { if (gate('bolt', 0.06)) { noise(0.2, { g: 0.26, f: 6000, to: 1100, q: 0.5 }); tone(1500, 0.14, { type: 'sawtooth', g: 0.06, to: 180 }); } },
    laser() { if (gate('laser', 0.08)) { tone(900, 0.36, { type: 'sawtooth', g: 0.12, to: 90, bus: shaper }); noise(0.34, { g: 0.14, f: 2600, to: 300 }); } },
    rush() { if (gate('rush', 0.5)) for (let i = 0; i < 4; i++) tone(hz(69 + i * 3), 0.1, { type: 'sawtooth', g: 0.11, at: i * 0.07, bus: shaper }); },
    snipe() { if (gate('snipe', 0.08)) { tone(2400, 0.16, { type: 'square', g: 0.1, to: 300 }); noise(0.12, { g: 0.22, f: 3200, to: 500 }); tone(hz(93), 0.2, { type: 'sine', g: 0.1, at: 0.04 }); } },
    raise() { if (gate('raise', 0.09)) tone(hz(60), 0.16, { type: 'triangle', g: 0.08, to: hz(79) }); },
    boom() { if (gate('boom', 0.045)) { noise(0.24, { g: 0.24, f: 520, to: 90, type: 'lowpass' }); tone(110, 0.2, { type: 'sine', g: 0.18, to: 40 }); } },
    hurt() { if (gate('hurt', 0.1)) { tone(190, 0.32, { type: 'sawtooth', g: 0.26, to: 42, bus: shaper }); noise(0.2, { g: 0.26, f: 500 }); } },
    heal() { if (gate('heal', 0.15)) [0, 4, 7].forEach((s, i) => tone(hz(76 + s), 0.16, { type: 'sine', g: 0.08, at: i * 0.05 })); },
    level() { if (gate('level', 0.2)) [0, 3, 7, 10, 12, 15].forEach((s, i) => tone(hz(69 + s), 0.3, { g: 0.13, at: i * 0.045, type: 'square' })); },
    select() { if (gate('select', 0.05)) { tone(hz(81), 0.09, { g: 0.14, type: 'square' }); tone(hz(88), 0.24, { g: 0.14, at: 0.06, type: 'square' }); } },
    evolve() {
      if (!gate('evolve', 0.3)) return;
      noise(0.9, { g: 0.16, f: 400, to: 7000 });
      [0, 7, 12, 19, 24, 28, 31].forEach((s, i) => tone(hz(57 + s), 0.75, { g: 0.12, at: i * 0.07, type: 'sawtooth' }));
    },
    reel(n) { if (gate('reel', 0.02)) { tone(scale(n % 10, 72), 0.05, { g: 0.1, type: 'square' }); } },
    jackpot(size) {
      if (!gate('jackpot', 0.3)) return;
      for (let i = 0; i < 6 + size * 3; i++) tone(scale(i, 72), 0.22, { g: 0.11, at: i * 0.05, type: 'square' });
      [0, 4, 7, 12].forEach(s => tone(hz(60 + s), 0.9, { g: 0.1, at: 0.1, type: 'sawtooth' }));
    },
    gaugeFull() { if (gate('gf', 0.5)) [0, 7, 12].forEach((s, i) => tone(hz(81 + s), 0.28, { g: 0.12, at: i * 0.06, type: 'square' })); },
    fever() {
      if (!gate('fever', 0.4)) return;
      tone(60, 0.9, { type: 'sine', g: 0.5, to: 30 });
      noise(1.0, { g: 0.3, f: 300, to: 8000, q: 0.4 });
      [0, 3, 7, 12, 15, 19, 24].forEach((s, i) => tone(hz(57 + s), 0.6, { g: 0.13, at: i * 0.035, type: 'sawtooth' }));
    },
    combo(n) { if (gate('combo', 0.1)) { const b = 72 + Math.min(12, n / 50); [0, 4, 7, 12].forEach((s, i) => tone(hz(b + s), 0.2, { g: 0.1, at: i * 0.035, type: 'square' })); } },
    warn() { if (gate('warn', 0.5)) for (let i = 0; i < 3; i++) { tone(440, 0.24, { type: 'sawtooth', g: 0.13, at: i * 0.34, to: 415, bus: shaper }); tone(220, 0.24, { type: 'square', g: 0.1, at: i * 0.34 }); } },
    breakShield() { if (gate('bs', 0.2)) { noise(0.5, { g: 0.36, f: 7000, to: 900, q: 0.4 }); [0, 5, 12, 17].forEach((s, i) => tone(hz(84 + s), 0.4, { g: 0.1, at: i * 0.03, type: 'triangle' })); } },
    shield() { if (gate('sh', 0.05)) { tone(1250, 0.12, { type: 'square', g: 0.09, to: 820 }); noise(0.08, { g: 0.16, f: 5200 }); } },
    bossDown() {
      if (!gate('bd', 0.5)) return;
      for (let i = 0; i < 6; i++) noise(0.4, { g: 0.34, f: 900, to: 70, type: 'lowpass', at: i * 0.13 });
      tone(90, 1.2, { type: 'sine', g: 0.5, to: 26 });
      [0, 4, 7, 12, 16, 19, 24].forEach((s, i) => tone(hz(60 + s), 0.8, { g: 0.12, at: 0.5 + i * 0.06, type: 'square' }));
    },
    gold() { if (gate('gold', 0.2)) for (let i = 0; i < 10; i++) tone(scale(i, 84), 0.1, { g: 0.09, at: i * 0.035, type: 'square' }); },
    loop(k) { if (gate('loop', 0.4)) { tone(70, 0.7, { type: 'sine', g: 0.4, to: 32 }); (k > 0.5 ? [0, 4, 7, 11, 12, 16, 19, 24] : [0, 7, 12]).forEach((s, i) => tone(hz(69 + s), 0.4, { g: 0.12, at: i * 0.06, type: 'triangle' })); } },
    dead() { if (gate('dead', 1)) { [0, -2, -5, -9, -12].forEach((s, i) => tone(hz(62 + s), 0.5, { g: 0.16, at: i * 0.17, type: 'sawtooth', bus: shaper })); noise(1.2, { g: 0.22, f: 900, to: 60, type: 'lowpass' }); } },
    clear() { if (gate('clear', 1)) [0, 4, 7, 12, 7, 12, 16, 19, 24].forEach((s, i) => tone(hz(60 + s), 0.6, { g: 0.15, at: i * 0.11, type: 'square' })); },
    parrot(n, wild) { // ピーチクしゃべる声
      if (!gate('parrot', 0.2)) return;
      for (let i = 0; i < Math.min(7, 2 + n / 6); i++) { const f = (wild ? 700 : 1150) + Math.random() * 620; tone(f, 0.075, { type: 'sawtooth', g: 0.05, at: i * 0.1, to: f * (Math.random() < 0.5 ? 1.5 : 0.72) }); tone(f * 2, 0.05, { type: 'square', g: 0.016, at: i * 0.1 }); }
    },
    jam() { if (gate('jam', 0.3)) { [0, -1, -5, -6].forEach((s, i) => tone(hz(70 + s), 0.3, { type: 'sawtooth', g: 0.12, at: i * 0.09, bus: shaper })); noise(0.5, { g: 0.16, f: 3000, to: 300 }); } },
    thaw() { if (gate('thaw', 0.2)) { tone(1900, 0.06, { type: 'square', g: 0.14 }); tone(1900, 0.06, { type: 'square', g: 0.14, at: 0.13 }); tone(300, 0.4, { type: 'sawtooth', g: 0.12, at: 0.26, to: 90, bus: shaper }); } },
    count(last) { if (gate('count', 0.2)) tone(hz(last ? 86 : 74), last ? 0.5 : 0.16, { type: 'square', g: 0.16 }); },
    ko() { if (gate('ko', 0.3)) { noise(0.3, { g: 0.3, f: 800, to: 90, type: 'lowpass' }); [0, 7, 12, 16, 19].forEach((s, i) => tone(hz(72 + s), 0.3, { g: 0.13, at: 0.05 + i * 0.05, type: 'square' })); } },
    ui() { if (gate('ui', 0.03)) tone(hz(76), 0.06, { g: 0.08, type: 'triangle' }); },
  };
  let gemStep = 0, gemAt = 0;
  const chord = () => Math.floor(step / 32) % 4;

  // ---- BGM：コンボが乗るほど音数が増える ----
  function schedule() {
    if (!ctx || ctx.state !== 'running') return;
    if (nextT < ctx.currentTime - 0.3) nextT = ctx.currentTime + 0.05; // 裏に回って止まっていた分は捨てる
    while (nextT < ctx.currentTime + 0.14) { playStep(step, nextT - ctx.currentTime); nextT += STEP; step++; }
    const cutoff = fever ? 14000 : 700 + energy * 5200;
    bgmFilter.frequency.setTargetAtTime(duckT > ctx.currentTime ? 350 : cutoff, ctx.currentTime, 0.12);
  }
  function playStep(n, at) {
    const s = n % 16, bar = Math.floor(n / 16), root = ROOTS[chord()], b = bgmBus, at0 = Math.max(0, at);
    const lv = fever ? 4 : energy * 3.2;
    if (s % 4 === 0) tone(150, 0.17, { type: 'sine', g: 0.75, to: 42, at: at0, bus: b });
    if (s % 4 === 2 || (lv > 2 && s % 4 === 3)) tone(hz(root - 12 + (s === 14 ? 7 : 0)), 0.13, { type: 'sawtooth', g: 0.3, at: at0, bus: b });
    if (lv > 0.7 && s % 4 === 2) noise(0.045, { g: 0.22, f: 8500, type: 'highpass', at: at0, bus: b });
    if (lv > 1.3 && (s === 4 || s === 12)) noise(0.13, { g: 0.34, f: 1700, at: at0, bus: b });
    if (lv > 1.8 && s % 2 === 1) noise(0.02, { g: 0.11, f: 9500, type: 'highpass', at: at0, bus: b });
    if (lv > 0.4) {
      const pat = [0, 7, 12, 15, 12, 7, 10, 12];
      if (s % 2 === 0 || lv > 2.4) tone(hz(root + 24 + pat[(n + bar) % 8]), 0.1, { type: 'square', g: 0.055 + lv * 0.012, at: at0, bus: b });
    }
    if (lv > 2.6 && s % 8 === 0) [0, 7, 12].forEach(x => tone(hz(root + 12 + x), 0.42, { type: 'sawtooth', g: 0.07, at: at0, bus: b }));
    if (fever && s % 4 === 0) tone(hz(root + 36 + [0, 3, 7, 10][(n / 4) % 4]), 0.2, { type: 'square', g: 0.1, at: at0, bus: b });
  }

  // 金のトラ：雲の上のような和音と、鈴の音。sec 秒つづき、そのあいだ BGM は遠くなる
  let holy = [];
  function tiger(sec) {
    if (!ctx || ctx.state !== 'running') return;
    hush();
    const bus = ctx.createGain(), t = ctx.currentTime, beat = sec / 6;
    bus.gain.setValueAtTime(0, t); bus.gain.linearRampToValueAtTime(1, t + 1.5); bus.gain.setValueAtTime(1, t + sec - 2); bus.gain.linearRampToValueAtTime(0, t + sec);
    bus.connect(seBus); holy.push(bus); duckT = t + sec;
    [[48, 64, 67, 72, 76], [53, 65, 69, 72, 77], [55, 62, 67, 71, 79], [57, 64, 69, 72, 76], [53, 65, 69, 72, 81], [48, 64, 67, 72, 84]].forEach((chord, i) => {
      chord.forEach((m, k) => { for (const d of [-0.07, 0.06]) tone(hz(m + d), beat * 1.25, { type: k ? 'triangle' : 'sine', g: k ? 0.055 : 0.16, at: i * beat, attack: beat * 0.35, bus }); });
      for (let n = 0; n < 8; n++) tone(hz(chord[1 + (n % 4)] + 12 + 12 * (n > 3)), 0.9, { type: 'sine', g: 0.05, at: i * beat + n * beat / 8, bus });
    });
    noise(sec, { g: 0.025, f: 6200, to: 5200, q: 0.5, bus });
  }
  const hush = () => { if (holy.length) duckT = 0; for (const b of holy) b.disconnect(); holy = []; };

  Dopa.Audio = {
    init, setVolume, sfx, tiger, hush,
    startBgm() { if (!ctx || timer) return; step = 0; nextT = ctx.currentTime + 0.08; timer = setInterval(schedule, 30); },
    stopBgm() { clearInterval(timer); timer = null; },
    // energy: 0〜1。fever 中は全部鳴る
    mood(e, f) { energy = e; fever = f; },
    duck(sec) { if (ctx) duckT = ctx.currentTime + sec; },
    unduck() { duckT = 0; },
  };
  // 音が使えない環境でも呼び出し側は気にしなくてよい
  for (const k in sfx) { const f = sfx[k]; sfx[k] = (...a) => { if (ctx) f(...a); }; }
})();
