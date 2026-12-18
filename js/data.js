// 系統・武器・強化・敵の数値表。バランス調整は基本ここだけ触ればよい。
(() => {
  'use strict';
  const Dopa = (globalThis.Dopa ??= {});

  // ビルドの系統。武器と強化の Lv 1つにつき 1 ポイント。たまるとランクが上がる
  // ranks は左から I〜IV。text は画面の説明文で、効果そのものは world.js の refresh() にある
  Dopa.LINES = {
    speed: { name: '速さ', color: '#ff9a2e', motto: '速く打つほど強い', how: '打つ速さで「テンポ」が上がり、速さの武器の威力が変わる', meter: 'テンポ',
      ranks: ['速さの武器の威力 +25%', '威力 +50%・打鍵弾 +1発', '威力 +75%・雷とレーザーの必要打鍵数 −25%', '威力 +100%・テンポ7割以上で攻撃力1.5倍'] },
    exact: { name: '正確さ', color: '#ff5fa2', motto: 'ミスしないほど強い', how: 'ミスなしで続けると「集中」が上がり、正確さの武器の威力が変わる。ミスすると集中は半分になる', meter: '集中',
      ranks: ['正確さの武器の威力 +25%', '威力 +50%・クリティカル率 +15%', '威力 +75%・クリティカルが2.5倍から4倍に', '威力 +100%・集中が最大なら攻撃力1.5倍'] },
    defend: { name: '守り', color: '#5aa9ff', motto: '手が止まっても強い', how: '打っていない間も、守りの武器が働き続ける', meter: '',
      ranks: ['守りの武器の威力 +25%', '威力 +50%・受けるダメージ −30%', '威力 +75%・やられると衝撃波で押し返す', '威力 +100%・HP半分以上で攻撃力1.5倍'] },
  };
  Dopa.RANK_AT = [3, 9, 15, 21];
  Dopa.RANK_NAME = ['', 'I', 'II', 'III', 'IV'];
  Dopa.COMMON = { name: '共通', color: '#ddd7e6' };

  // 育ち方。同じ系統の中に3種類を1つずつ置いてある（早熟でしのぎ、大器晩成で仕上げる）
  Dopa.GROWS = {
    early: { name: '早熟', note: '取ってすぐ強い。後半の伸びは小さい' },
    steady: { name: '堅実', note: '上げた分だけ伸びる' },
    late: { name: '大器晩成', note: '最初は弱いが、Lv4から一気に化ける' },
  };
  Dopa.LUCKY = 0.13; // 強化が一度に2段階上がる確率

  // 武器（攻撃アイテム）：lv は Lv1〜5、evo は進化後。pair はその進化に必要な強化。
  // power はそのLvの強さの目安（育ち方のグラフ用）。label は数値の呼び名。レベルアップの「威力 26 → 34」はここから作る
  Dopa.WEAPONS = {
    shot: { name: '打鍵弾', icon: '弾', line: null,
      desc: '打つたびに文字が敵へ飛ぶ。いちばん伸ばしている系統に染まる',
      label: { dmg: '威力', n: '弾の数', pierce: '貫通' },
      grow: 'steady', power: s => s.n * s.dmg * (1 + 0.25 * s.pierce),
      lv: [{ dmg: 11, n: 1, pierce: 0 }, { dmg: 16, n: 1, pierce: 1 }, { dmg: 17, n: 2, pierce: 1 }, { dmg: 22, n: 2, pierce: 1 }, { dmg: 23, n: 3, pierce: 1 }],
      // 打鍵弾だけは、系統ごとに進化先が違う（Lv5＋系統ランクII以上）
      evos: {
        speed: { name: 'ゲシュタルト崩壊砲', desc: '1打で5発。とにかく数で押す', stat: { dmg: 30, n: 5, pierce: 2 } },
        exact: { name: '一字入魂', desc: '重い1発。全部の敵を貫き、クリティカルが出やすい', stat: { dmg: 105, n: 1, pierce: 99, size: 22, crit: 0.25 } },
        defend: { name: '文鎮砲', desc: '3発の重い弾が、当たった敵を大きく押し返す', stat: { dmg: 46, n: 3, pierce: 0, size: 14, push: 330 } },
      } },

    bolt: { name: '連鎖変換', icon: '雷', line: 'speed', pair: 'haste', evoName: '一括変換サンダー',
      desc: '決まった打鍵数ごとに、雷が敵から敵へ走る',
      evoDesc: '6打ごとに13体をつらぬく雷',
      label: { every: '必要打鍵数', chain: '連鎖', dmg: '威力' },
      grow: 'steady', power: s => (s.dmg * s.chain) / s.every,
      lv: [{ every: 12, chain: 3, dmg: 30 }, { every: 12, chain: 4, dmg: 38 }, { every: 11, chain: 4, dmg: 52 }, { every: 11, chain: 5, dmg: 58 }, { every: 10, chain: 6, dmg: 58 }],
      evo: { every: 6, chain: 13, dmg: 84 } },
    laser: { name: '傍線レーザー', icon: '線', line: 'speed', pair: 'tempo', evoName: '六重傍線レーザー',
      desc: '決まった打鍵数ごとに、直線を焼き払う',
      evoDesc: '13打ごとに6本の光線',
      label: { every: '必要打鍵数', dmg: '威力', w: '太さ' },
      grow: 'late', power: s => (s.dmg * s.w) / s.every,
      lv: [{ every: 26, dmg: 60, w: 26, n: 1 }, { every: 26, dmg: 82, w: 28, n: 1 }, { every: 24, dmg: 110, w: 32, n: 1 }, { every: 21, dmg: 170, w: 42, n: 1 }, { every: 18, dmg: 220, w: 50, n: 1 }],
      evo: { every: 13, dmg: 250, w: 54, n: 6 } },
    orbit: { name: '活字オービット', icon: '活', line: 'speed', pair: 'dopa', evoName: '超高速輪転機',
      desc: 'まわりを回る活字。速く打つほど速く回る',
      evoDesc: '二重の輪が高速で回り続ける',
      label: { n: '活字の数', dmg: '威力', r: '輪の大きさ' },
      grow: 'early', power: s => s.n * s.dmg,
      lv: [{ n: 3, r: 125, dmg: 24 }, { n: 4, r: 130, dmg: 28 }, { n: 4, r: 140, dmg: 38 }, { n: 5, r: 145, dmg: 38 }, { n: 5, r: 155, dmg: 41 }],
      evo: { n: 12, r: 165, dmg: 66 } },

    nova: { name: '改行ノヴァ', icon: '改', line: 'exact', pair: 'area', evoName: '無限スクロール',
      desc: '文節を打ち終えると衝撃波。ノーミスなら威力2倍',
      evoDesc: '画面いっぱいの二重衝撃波。ノーミスなら威力2倍',
      label: { r: '範囲', dmg: '威力' },
      grow: 'early', power: s => s.dmg * s.r * s.r,
      lv: [{ r: 165, dmg: 30 }, { r: 180, dmg: 42 }, { r: 195, dmg: 50 }, { r: 205, dmg: 54 }, { r: 215, dmg: 56 }],
      evo: { r: 410, dmg: 84 } },
    missile: { name: '句点ミサイル', icon: '句', line: 'exact', pair: 'zone', evoName: '三点リーダー爆撃',
      desc: '文節を打ち終えると追尾弾。ノーミスなら威力2倍',
      evoDesc: '文節ごとに12発の爆撃。ノーミスなら威力2倍',
      label: { n: 'ミサイル', dmg: '威力', r: '爆発の範囲' },
      grow: 'steady', power: s => s.n * s.dmg * s.r,
      lv: [{ n: 2, dmg: 28, r: 48 }, { n: 3, dmg: 29, r: 50 }, { n: 3, dmg: 38, r: 58 }, { n: 4, dmg: 40, r: 60 }, { n: 5, dmg: 40, r: 62 }],
      evo: { n: 12, dmg: 56, r: 78 } },
    snipe: { name: '朱筆スナイプ', icon: '朱', line: 'exact', pair: 'crit', evoName: 'はなまる満点砲',
      desc: 'ミスなしで打ち続けると、いちばん硬い敵に必ずクリティカル',
      evoDesc: 'ミスなし8打ごとに、硬い敵4体をまとめて撃ち抜く',
      label: { every: '必要なノーミス', n: '標的の数', dmg: '威力' },
      grow: 'late', power: s => (s.n * s.dmg) / s.every,
      lv: [{ every: 16, n: 1, dmg: 40 }, { every: 16, n: 1, dmg: 58 }, { every: 14, n: 1, dmg: 84 }, { every: 12, n: 2, dmg: 90 }, { every: 10, n: 2, dmg: 135 }],
      evo: { every: 8, n: 4, dmg: 180 } },

    sentry: { name: '校正ドローン', icon: '校', line: 'defend', pair: 'guard', evoName: '編集部総動員',
      desc: '打っていない間も、勝手に撃ち続ける',
      evoDesc: '6機が赤ペンを乱射する',
      label: { n: 'ドローン', cd: '発射の間隔', dmg: '威力' },
      grow: 'early', power: s => (s.n * s.dmg) / s.cd,
      lv: [{ n: 2, cd: 0.75, dmg: 10 }, { n: 2, cd: 0.58, dmg: 13 }, { n: 2, cd: 0.48, dmg: 15 }, { n: 2, cd: 0.43, dmg: 16 }, { n: 2, cd: 0.4, dmg: 17 }],
      evo: { n: 6, cd: 0.38, dmg: 20 } },
    frost: { name: '消しゴム結界', icon: '消', line: 'defend', pair: 'regen', evoName: '修正液の海',
      desc: '近づく敵を遅くして、少しずつ削る',
      evoDesc: '広い範囲で敵がほぼ止まる',
      label: { r: '範囲', slow: '減速', dps: '毎秒の威力' },
      grow: 'steady', power: s => s.dps * s.r * s.r,
      lv: [{ r: 150, slow: 0.28, dps: 17 }, { r: 170, slow: 0.32, dps: 23 }, { r: 180, slow: 0.36, dps: 31 }, { r: 195, slow: 0.4, dps: 37 }, { r: 210, slow: 0.44, dps: 42 }],
      evo: { r: 305, slow: 0.6, dps: 84 } },
    mine: { name: '付箋トラップ', icon: '付', line: 'defend', pair: 'hp', evoName: '全面付箋貼り',
      desc: 'まわりに付箋を貼る。敵が踏むと爆発する',
      evoDesc: '付箋を20枚まで、次々に貼り続ける',
      label: { n: '付箋の枚数', cd: '貼る間隔', dmg: '威力', r: '爆発の範囲' },
      grow: 'late', power: s => (s.dmg * s.r) / s.cd,
      lv: [{ n: 4, cd: 1.9, dmg: 52, r: 66 }, { n: 4, cd: 1.7, dmg: 70, r: 70 }, { n: 6, cd: 1.5, dmg: 96, r: 78 }, { n: 8, cd: 1.1, dmg: 130, r: 90 }, { n: 11, cd: 0.8, dmg: 165, r: 102 }],
      evo: { n: 20, cd: 0.35, dmg: 210, r: 118 } },
  };

  // 強化（ステータスアイテム）：lv は Lv1〜5 の効果（足し込んだ合計）
  Dopa.PASSIVES = {
    haste: { name: 'ショートカット', icon: '短', line: 'speed', desc: '雷とレーザーに必要な打鍵数が減る', label: '必要打鍵数', lv: [-12, -18, -22, -25, -27], grow: 'early', unit: '%' },
    tempo: { name: '早打ち', icon: '早', line: 'speed', desc: 'テンポが高いほど攻撃力アップ', label: 'テンポ最大で攻撃力', lv: [7, 16, 30, 52, 88], grow: 'late', unit: '%' },
    dopa: { name: '栄養ドリンク', icon: '飲', line: 'speed', desc: 'ドパゲージが早くたまり、フィーバーも1秒ずつ延びる', label: 'ドパゲージ', lv: [15, 30, 45, 60, 75], grow: 'steady', unit: '%' },
    crit: { name: '太字', icon: '太', line: 'exact', desc: 'クリティカルが出やすくなる', label: 'クリティカル率', lv: [10, 17, 22, 26, 29], grow: 'early', unit: '%' },
    area: { name: '拡大鏡', icon: '拡', line: 'exact', desc: '衝撃波・爆発・結界が広がる', label: '攻撃範囲', lv: [10, 20, 30, 40, 50], grow: 'steady', unit: '%' },
    zone: { name: '集中線', icon: '集', line: 'exact', desc: 'ミスなしが続くほど攻撃力アップ', label: '50打ノーミスで攻撃力', lv: [7, 16, 30, 52, 88], grow: 'late', unit: '%' },
    hp: { name: '厚紙', icon: '厚', line: 'defend', desc: '最大HPが増え、その場で30回復', label: '最大HP', lv: [35, 55, 70, 80, 90], grow: 'early', unit: '' },
    regen: { name: '推敲', icon: '推', line: 'defend', desc: '文節を打ち終えるたびに回復', label: '文節ごとにHP', lv: [1, 2, 3, 5, 8], grow: 'late', unit: '' },
    guard: { name: 'バックスペース', icon: '戻', line: 'defend', desc: 'ミスを帳消しにする（40打で1回ぶん戻る）', label: '帳消しの回数', lv: [1, 2, 3, 4, 5], grow: 'steady', unit: '回' },
    atk: { name: '筆圧', icon: '圧', line: null, desc: 'すべての攻撃が強くなる', label: '攻撃力', lv: [10, 20, 30, 40, 50], grow: 'steady', unit: '%' },
    xp: { name: '速読', icon: '読', line: null, desc: 'レベルが上がりやすくなる', label: '経験値', lv: [22, 35, 44, 50, 54], grow: 'early', unit: '%' },
  };

  // 特別強化：宝箱だけで手に入る。攻撃・ステータスの枠は使わない。効果そのものは world.js の refresh() と apply() にある
  // max は重ねられる回数、w は出やすさ、label / from / add / unit は「引き直し 3 → 7回」の表示用
  Dopa.SPECIALS = {
    fuse: { name: '合成の許可証', icon: '合', max: 3, w: 1.5, desc: '2つのアイテムを1枠にまとめる。枠が1つ空き、まとめた2つの効果は1.5倍', label: '合成できる回数', from: 0, add: 1, unit: '回' },
    study: { name: 'ベストセラー', icon: '売', max: 3, w: 1.2, desc: 'もらえる経験値が増える', label: '経験値', from: 0, add: 35, unit: '%' },
    wide: { name: '編集会議', icon: '議', max: 2, w: 1.2, desc: 'レベルアップの選択肢が1枚増える', label: '選択肢', from: 3, add: 1, unit: '枚' },
    redraw: { name: '書き直し用紙', icon: '直', max: 3, w: 1.1, desc: 'レベルアップの引き直しが4回増える', label: '引き直し', from: 0, add: 4, unit: '回' },
    revive: { name: '再版決定', icon: '再', max: 2, w: 1.2, desc: 'やられても1度だけ、HP半分で復活して敵を吹き飛ばす', label: '復活', from: 0, add: 1, unit: '回' },
    color: { name: '巻頭カラー', icon: '巻', max: 10, w: 0.9, desc: 'すべての攻撃が強くなる', label: '攻撃力', from: 0, add: 25, unit: '%' },
    bold: { name: '倍角文字', icon: '倍', max: 2, w: 0.9, desc: '強化が一度に2段階上がりやすくなる', label: '2段階アップの確率', from: 13, add: 25, unit: '%' },
    major: { name: '専門誌', icon: '専', max: 3, w: 1, desc: 'いちばん伸ばしている系統に、まとめて4ポイント', label: '系統ポイント', from: 0, add: 4, unit: '' },
    cover: { name: '特装版', icon: '装', max: 3, w: 0.9, desc: '最大HPが増え、HPが全回復する', label: '最大HP', from: 0, add: 50, unit: '' },
    night: { name: '徹夜のノリ', icon: '夜', max: 2, w: 0.8, desc: 'ドパ解放が4秒長くなる。取ったときにゲージも満タン', label: 'ドパ解放', from: 0, add: 4, unit: '秒' },
    redpen: { name: '鬼の赤字', icon: '鬼', max: 2, w: 0.8, desc: 'ボスへのダメージが増え、盾を1枚多く割る', label: 'ボスへのダメージ', from: 0, add: 50, unit: '%' },
  };
  Dopa.FUSE_MUL = 1.5;    // 合成した2つの効果
  Dopa.JACKPOT = 0.15;    // 宝箱が大当たり（2つ選べる）になる確率
  Dopa.REROLLS = 3;       // はじめから使える引き直し

  Dopa.MAX_LV = 5;
  Dopa.WEAPON_SLOTS = 5;
  Dopa.PASSIVE_SLOTS = 5;

  // 敵は「文字化け」。sides は枠の角数
  Dopa.ENEMIES = {
    drone: { hp: 14, r: 19, spd: 44, dmg: 8, xp: 1, color: '#ff3d8b', sides: 6, glyphs: '縺繧繝' },
    swift: { hp: 9, r: 13, spd: 92, dmg: 5, xp: 1, color: '#f4ff3a', sides: 3, glyphs: 'ｱｶｻ', frail: true },
    weaver: { hp: 28, r: 18, spd: 60, dmg: 8, xp: 2, color: '#35d0ff', sides: 4, glyphs: '譁蟄' },
    tank: { hp: 130, r: 32, spd: 27, dmg: 20, xp: 6, color: '#ff9a2e', sides: 8, glyphs: '鬯驛' },
    splitter: { hp: 56, r: 25, spd: 38, dmg: 10, xp: 3, color: '#3dffa2', sides: 5, glyphs: '蛻髮' },
    mini: { hp: 10, r: 12, spd: 72, dmg: 4, xp: 1, color: '#3dffa2', sides: 5, glyphs: 'ﾂﾃ', frail: true },
    shooter: { hp: 42, r: 20, spd: 42, dmg: 8, xp: 3, color: '#b7a6ff', sides: 4, glyphs: '�' },
    shot: { hp: 1, r: 8, spd: 135, dmg: 6, xp: 0, color: '#ff5d3a', sides: 0, glyphs: '', frail: true },
    gold: { hp: 90, r: 22, spd: 120, dmg: 0, xp: 0, color: '#ffd84a', sides: 10, glyphs: '金' },
    boss: { hp: 900, r: 58, spd: 46, dmg: 18, xp: 0, color: '#ff3d8b', sides: 12, glyphs: '誤' },
  };

  Dopa.WAVE_LEN = 75;
  // 波の性格。count は敵の数、tough は硬さの倍率。2〜5波目はプレイごとに順番が変わる
  Dopa.FEELS = [
    { name: '大群', count: 1.75, tough: 0.6 },
    { name: '重量級', count: 0.6, tough: 1.75 },
    { name: '小康', count: 0.75, tough: 0.8 },
    { name: '猛攻', count: 1.25, tough: 1.1 },
  ];
  Dopa.FIRST_FEEL = { name: '様子見', count: 1, tough: 1 };
  Dopa.LAST_FEEL = { name: '総攻撃', count: 1.25, tough: 1.15 };
  Dopa.WAVES = [
    { name: '第一稿', mix: { drone: 10, swift: 2 }, boss: { name: '脱字ゴーレム', glyph: '脱', color: '#ff9a2e' } },
    { name: '第二稿', mix: { drone: 8, swift: 4, weaver: 5 }, boss: { name: '誤変換キメラ', glyph: '誤', color: '#35d0ff' } },
    { name: '第三稿', mix: { drone: 6, weaver: 4, splitter: 4, tank: 1.2, swift: 3 }, boss: { name: '文字化ケルベロス', glyph: '化', color: '#3dffa2' } },
    { name: '第四稿', mix: { drone: 6, shooter: 3, splitter: 3, tank: 1.6, swift: 5 }, boss: { name: '二重敬語ハイドラ', glyph: '敬', color: '#b7a6ff' } },
    { name: '第五稿', mix: { weaver: 6, shooter: 3, tank: 2.4, splitter: 4, swift: 6 }, boss: { name: '句読点デーモン', glyph: '読', color: '#f4ff3a' } },
    { name: '最終稿', mix: { drone: 6, weaver: 5, shooter: 3, tank: 3, splitter: 5, swift: 7 }, boss: { name: '誤字王タイポン', glyph: '王', color: '#ff3d8b', final: true } },
  ];

  // 目安の打鍵速度（1分あたりの打鍵数）。敵の硬さと数がこれに比例する
  Dopa.DIFFICULTY = {
    auto: { name: 'おまかせ', kpm: 0, note: '打つ速さに合わせて変化' },
    easy: { name: 'やさしい', kpm: 90, note: '目安 90打/分' },
    normal: { name: 'ふつう', kpm: 180, note: '目安 180打/分' },
    hard: { name: 'むずかしい', kpm: 300, note: '目安 300打/分' },
    oni: { name: '鬼', kpm: 450, note: '目安 450打/分' },
  };

  Dopa.RANKS = [
    [550, '指が残像'], [450, '人間プリンター'], [360, '速記の達人'], [280, 'タイプライター'],
    [210, '敏腕編集者'], [150, '見習い記者'], [90, '清書係'], [0, '原稿用紙の住人'],
  ];
})();
