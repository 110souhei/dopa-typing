// 系統・武器・強化・敵の数値表。バランス調整は基本ここだけ触ればよい。
(() => {
  'use strict';
  const Dopa = (globalThis.Dopa ??= {});

  // ビルドの系統。武器と強化の Lv 1つにつき 1 ポイント。たまるとランクが上がる
  // ranks は左から I〜IV。text は画面の説明文で、効果そのものは world.js の refresh() にある
  Dopa.LINES = {
    speed: { name: '速さ', color: '#ff9a2e', motto: '速く打つほど強い', how: '速さの武器は「打/分」がそのまま威力に足される。いつもより速く打つと「テンポ」が上がる', meter: 'テンポ',
      ranks: ['速さの武器の威力 +25%', '威力 +50%・打鍵弾 +1発', '威力 +75%・雷とレーザーの必要打鍵数 −25%', '威力 +100%・テンポ7割以上ですべての威力1.5倍'] },
    exact: { name: '正確さ', color: '#ff5fa2', motto: 'ミスしないほど強い', how: 'ノーミスで続けた打鍵数が「正確さ」になり（100まで）、正確さの武器の威力に足される。ミスすると半分になる', meter: '正確さ',
      ranks: ['正確さの武器の威力 +25%', '威力 +50%・クリティカル率 +15%', '威力 +75%・クリティカルが2.5倍から4倍に', '威力 +100%・正確さ50以上ですべての威力1.5倍'] },
    defend: { name: '守り', color: '#5aa9ff', motto: '手が止まっても強い', how: '打っていない間も、守りの武器が働き続ける。最大HPが威力に足される', meter: '',
      ranks: ['守りの武器の威力 +25%', '威力 +50%・受けるダメージ −30%', '威力 +75%・やられると衝撃波で押し返す', '威力 +100%・HP半分以上ですべての威力1.5倍'] },
    summon: { name: '召喚', style: '召喚使い', color: '#c084ff', motto: '仲間が多いほど強い', how: 'ドローンやよみがえった敵が、仲間になって戦う。召喚の武器は、仲間の数が威力に足される', meter: '軍勢',
      ranks: ['召喚の武器の威力 +25%', '威力 +50%・仲間の上限 +2体', '威力 +75%・仲間が消えるとき爆発する', '威力 +100%・仲間10体以上ですべての威力1.5倍'] },
  };
  Dopa.RANK_AT = [3, 9, 15, 21];
  Dopa.RANK_NAME = ['', 'I', 'II', 'III', 'IV'];
  Dopa.COMMON = { name: '共通', color: '#ddd7e6' };

  // ---- ステータスとダメージ ----
  // 武器の威力 ＝ 基礎(dmg) ＋ ステータス × 反映率。下のキーが、そのまま武器の表に出てくる反映率の名前
  Dopa.STATS = {
    ad: { name: '物攻', full: '物理攻撃力', color: '#ff7a5c' },
    ap: { name: '魔攻', full: '魔法攻撃力', color: '#45e0d4' },
    any: { name: '攻撃力', full: '物攻と魔攻の高いほう', color: '#d9cfe6' },
    spd: { name: '打/分', full: '打つ速さ', color: '#ff9a2e' },
    acc: { name: '正確さ', full: 'ノーミスで続けた打鍵数（100まで）', color: '#ff5fa2' },
    hp: { name: '最大HP', full: '最大HP', color: '#5aa9ff' },
    army: { name: '仲間', full: '仲間の数（10体まで）', color: '#c084ff' },
  };
  // ダメージの種類。物理は物防、魔法は魔防で減る。確定は減らない。any は物攻と魔攻の高いほうになる
  Dopa.TYPES = { phys: { name: '物理', color: '#ff7a5c' }, magic: { name: '魔法', color: '#45e0d4' }, true: { name: '確定', color: '#f5f2ea' }, any: { name: '物理か魔法', color: '#d9cfe6' } };
  Dopa.BASE_ATK = 10;  // はじめの物攻・魔攻
  Dopa.GROW_ATK = 1.2; // レベルが1上がるごとに増える物攻・魔攻
  Dopa.ACC_MAX = 100;

  // 育ち方。同じ系統の中に3種類を1つずつ置いてある（早熟でしのぎ、大器晩成で仕上げる）
  // ratio は攻撃アイテム（反映率のちがい）、note はステータスアイテムの説明
  Dopa.GROWS = {
    early: { name: '早熟', ratio: '基礎が高く反映率は低い。取ってすぐ強い', note: '取ってすぐ強い。後半の伸びは小さい' },
    steady: { name: '堅実', ratio: '基礎と反映率のバランス型', note: '上げた分だけ伸びる' },
    late: { name: '大器晩成', ratio: '基礎は低いが反映率が高い。攻撃力を育てるほど化ける', note: '最初は弱いが、Lv4から一気に化ける' },
  };
  Dopa.LUCKY = 0.13; // 強化が一度に2段階上がる確率

  // 武器（攻撃アイテム）：lv は Lv1〜5、evo は進化後。pair はその進化に必要な強化。
  // type はダメージの種類、dmg は基礎の威力、ad / ap / any / spd / acc / hp / army は反映率（army だけは仲間1体あたりの威力）
  Dopa.WEAPONS = {
    shot: { name: '打鍵弾', icon: '弾', line: null, type: 'any', grow: 'steady',
      desc: '打つたびに文字が敵へ飛ぶ。いちばん伸ばしている系統に染まる',
      label: { dmg: '威力', n: '弾の数', pierce: '貫通' },
      lv: [{ dmg: 3, any: 0.3, spd: 0.02, acc: 0.04, n: 1, pierce: 0 }, { dmg: 5, any: 0.34, spd: 0.02, acc: 0.04, n: 1, pierce: 1 }, { dmg: 5, any: 0.34, spd: 0.02, acc: 0.04, n: 2, pierce: 1 }, { dmg: 7, any: 0.37, spd: 0.02, acc: 0.04, n: 2, pierce: 1 }, { dmg: 8, any: 0.38, spd: 0.02, acc: 0.04, n: 3, pierce: 1 }],
      // 打鍵弾だけは、系統ごとに進化先が違う（Lv5＋系統ランクII以上）
      evos: {
        speed: { name: 'ゲシュタルト崩壊砲', desc: '1打で5発。とにかく数で押す', stat: { dmg: 10, any: 0.45, spd: 0.05, n: 5, pierce: 2 } },
        exact: { name: '一字入魂', desc: '重い1発。全部の敵を貫く確定ダメージ。クリティカルも出やすい', stat: { type: 'true', dmg: 30, any: 1.1, acc: 0.9, n: 1, pierce: 99, size: 22, crit: 0.25 } },
        defend: { name: '文鎮砲', desc: '3発の重い弾が、当たった敵を大きく押し返す', stat: { dmg: 15, any: 0.6, hp: 0.1, n: 3, pierce: 0, size: 14, push: 330 } },
        summon: { name: '言霊', desc: '3発。この弾で倒した敵が、ときどき言霊になって戦う', stat: { dmg: 12, any: 0.5, army: 1, n: 3, pierce: 1, soul: 0.35 } },
      } },

    bolt: { name: '連鎖変換', icon: '雷', line: 'speed', type: 'magic', grow: 'steady', pair: 'haste', evoName: '一括変換サンダー',
      desc: '決まった打鍵数ごとに、雷が敵から敵へ走る',
      evoDesc: '6打ごとに13体をつらぬく雷',
      label: { every: '必要打鍵数', chain: '連鎖', dmg: '威力' },
      lv: [{ every: 12, chain: 3, dmg: 12, ap: 0.6, spd: 0.07 }, { every: 12, chain: 4, dmg: 16, ap: 0.65, spd: 0.08 }, { every: 11, chain: 4, dmg: 22, ap: 0.75, spd: 0.09 }, { every: 11, chain: 5, dmg: 24, ap: 0.8, spd: 0.09 }, { every: 10, chain: 6, dmg: 24, ap: 0.85, spd: 0.09 }],
      evo: { every: 6, chain: 13, dmg: 35, ap: 1.1, spd: 0.13 } },
    laser: { name: '傍線レーザー', icon: '線', line: 'speed', type: 'magic', grow: 'late', pair: 'tempo', evoName: '六重傍線レーザー',
      desc: '決まった打鍵数ごとに、直線を焼き払う',
      evoDesc: '13打ごとに6本の光線',
      label: { every: '必要打鍵数', dmg: '威力', w: '太さ' },
      lv: [{ every: 26, dmg: 15, ap: 1.4, spd: 0.18, w: 26, n: 1 }, { every: 26, dmg: 18, ap: 1.7, spd: 0.2, w: 28, n: 1 }, { every: 24, dmg: 20, ap: 2.2, spd: 0.22, w: 32, n: 1 }, { every: 21, dmg: 25, ap: 3.1, spd: 0.26, w: 42, n: 1 }, { every: 18, dmg: 30, ap: 3.9, spd: 0.3, w: 50, n: 1 }],
      evo: { every: 13, dmg: 40, ap: 4.3, spd: 0.36, w: 54, n: 6 } },
    orbit: { name: '活字オービット', icon: '活', line: 'speed', type: 'phys', grow: 'early', pair: 'dopa', evoName: '超高速輪転機',
      desc: 'まわりを回る活字。速く打つほど速く回る',
      evoDesc: '二重の輪が高速で回り続ける',
      label: { n: '活字の数', dmg: '威力', r: '輪の大きさ' },
      lv: [{ n: 3, r: 125, dmg: 16, ad: 0.2, spd: 0.04 }, { n: 4, r: 130, dmg: 20, ad: 0.22, spd: 0.04 }, { n: 4, r: 140, dmg: 31, ad: 0.25, spd: 0.04 }, { n: 5, r: 145, dmg: 32, ad: 0.27, spd: 0.04 }, { n: 5, r: 155, dmg: 37, ad: 0.28, spd: 0.04 }],
      evo: { n: 12, r: 165, dmg: 60, ad: 0.4, spd: 0.09 } },

    nova: { name: '改行ノヴァ', icon: '改', line: 'exact', type: 'magic', grow: 'early', pair: 'area', evoName: '無限スクロール',
      desc: '文節を打ち終えると衝撃波。ノーミスなら威力2倍',
      evoDesc: '画面いっぱいの二重衝撃波。ノーミスなら威力2倍',
      label: { r: '範囲', dmg: '威力' },
      lv: [{ r: 165, dmg: 25, ap: 0.25, acc: 0.15 }, { r: 180, dmg: 38, ap: 0.28, acc: 0.17 }, { r: 195, dmg: 48, ap: 0.3, acc: 0.18 }, { r: 205, dmg: 57, ap: 0.32, acc: 0.2 }, { r: 215, dmg: 63, ap: 0.33, acc: 0.2 }],
      evo: { r: 410, dmg: 89, ap: 0.5, acc: 0.4 } },
    missile: { name: '句点ミサイル', icon: '句', line: 'exact', type: 'phys', grow: 'steady', pair: 'zone', evoName: '三点リーダー爆撃',
      desc: '文節を打ち終えると追尾弾。ノーミスなら威力2倍',
      evoDesc: '文節ごとに12発の爆撃。ノーミスなら威力2倍',
      label: { n: 'ミサイル', dmg: '威力', r: '爆発の範囲' },
      lv: [{ n: 2, dmg: 16, ad: 0.55, acc: 0.16, r: 48 }, { n: 3, dmg: 17, ad: 0.55, acc: 0.16, r: 50 }, { n: 3, dmg: 20, ad: 0.6, acc: 0.17, r: 58 }, { n: 4, dmg: 21, ad: 0.62, acc: 0.18, r: 60 }, { n: 5, dmg: 21, ad: 0.65, acc: 0.18, r: 62 }],
      evo: { n: 12, dmg: 28, ad: 0.7, acc: 0.28, r: 78 } },
    snipe: { name: '朱筆スナイプ', icon: '朱', line: 'exact', type: 'true', grow: 'late', pair: 'crit', evoName: 'はなまる満点砲',
      desc: 'ミスなしで打ち続けると、いちばん硬い敵に必ずクリティカル',
      evoDesc: 'ミスなし8打ごとに、硬い敵4体をまとめて撃ち抜く',
      label: { every: '必要なノーミス', n: '標的の数', dmg: '威力' },
      lv: [{ every: 16, n: 1, dmg: 6, ad: 1.1, acc: 0.4 }, { every: 16, n: 1, dmg: 8, ad: 1.4, acc: 0.45 }, { every: 14, n: 1, dmg: 10, ad: 1.9, acc: 0.5 }, { every: 12, n: 2, dmg: 12, ad: 2, acc: 0.55 }, { every: 10, n: 2, dmg: 15, ad: 2.4, acc: 0.6 }],
      evo: { every: 8, n: 4, dmg: 20, ad: 3.2, acc: 0.9 } },

    sentry: { name: '校正ドローン', icon: '校', line: 'defend', type: 'phys', grow: 'early', pair: 'guard', evoName: '編集部総動員',
      desc: '打っていない間も、勝手に撃ち続ける',
      evoDesc: '6機が赤ペンを乱射する',
      label: { n: 'ドローン', cd: '発射の間隔', dmg: '威力' },
      lv: [{ n: 2, cd: 0.75, dmg: 7, ad: 0.12, hp: 0.02 }, { n: 2, cd: 0.58, dmg: 9, ad: 0.13, hp: 0.02 }, { n: 2, cd: 0.48, dmg: 11, ad: 0.14, hp: 0.02 }, { n: 2, cd: 0.43, dmg: 12, ad: 0.15, hp: 0.02 }, { n: 2, cd: 0.4, dmg: 13, ad: 0.15, hp: 0.02 }],
      evo: { n: 6, cd: 0.38, dmg: 14, ad: 0.18, hp: 0.03 } },
    frost: { name: '消しゴム結界', icon: '消', line: 'defend', type: 'magic', grow: 'steady', pair: 'regen', evoName: '修正液の海',
      desc: '近づく敵を遅くして、少しずつ削る',
      evoDesc: '広い範囲で敵がほぼ止まる',
      label: { r: '範囲', slow: '減速', dmg: '毎秒の威力' },
      lv: [{ r: 150, slow: 0.28, dmg: 8, ap: 0.4, hp: 0.04 }, { r: 170, slow: 0.32, dmg: 10, ap: 0.45, hp: 0.05 }, { r: 180, slow: 0.36, dmg: 14, ap: 0.5, hp: 0.05 }, { r: 195, slow: 0.4, dmg: 17, ap: 0.52, hp: 0.05 }, { r: 210, slow: 0.44, dmg: 19, ap: 0.55, hp: 0.055 }],
      evo: { r: 305, slow: 0.6, dmg: 40, ap: 1, hp: 0.14 } },
    mine: { name: '付箋トラップ', icon: '付', line: 'defend', type: 'phys', grow: 'late', pair: 'hp', evoName: '全面付箋貼り',
      desc: 'まわりに付箋を貼る。敵が踏むと爆発する',
      evoDesc: '付箋を20枚まで、次々に貼り続ける',
      label: { n: '付箋の枚数', cd: '貼る間隔', dmg: '威力', r: '爆発の範囲' },
      lv: [{ n: 4, cd: 1.9, dmg: 12, ad: 1.5, hp: 0.2, r: 66 }, { n: 4, cd: 1.7, dmg: 14, ad: 1.7, hp: 0.2, r: 70 }, { n: 6, cd: 1.5, dmg: 18, ad: 2.1, hp: 0.22, r: 78 }, { n: 8, cd: 1.1, dmg: 24, ad: 2.6, hp: 0.22, r: 90 }, { n: 11, cd: 0.8, dmg: 28, ad: 2.9, hp: 0.22, r: 102 }],
      evo: { n: 20, cd: 0.35, dmg: 35, ad: 3.6, hp: 0.3, r: 118 } },

    ram: { name: '突撃ドローン', icon: '突', line: 'summon', type: 'phys', grow: 'early', pair: 'swift', evoName: 'ドローン艦隊',
      desc: 'ドローンが敵へ飛んでいき、体当たりする。壊れても作り直す',
      evoDesc: '10機の艦隊が、次々に体当たりする',
      label: { n: 'ドローン', dmg: '威力', hits: '体当たりの回数' },
      lv: [{ n: 2, dmg: 19, ad: 0.2, army: 0.8, hits: 4 }, { n: 3, dmg: 19, ad: 0.21, army: 0.8, hits: 4 }, { n: 3, dmg: 24, ad: 0.22, army: 0.8, hits: 5 }, { n: 4, dmg: 24, ad: 0.23, army: 0.8, hits: 5 }, { n: 4, dmg: 26, ad: 0.25, army: 0.8, hits: 6 }],
      evo: { n: 10, dmg: 32, ad: 0.32, army: 1, hits: 8 } },
    necro: { name: 'ネクロマンサー', icon: '霊', line: 'summon', type: 'magic', grow: 'late', pair: 'crew', evoName: '文字化け大行進',
      desc: '倒した敵が、ときどき味方になってよみがえる',
      evoDesc: '倒した敵が必ずよみがえる。ボスまで味方になる',
      label: { rate: 'よみがえる確率', n: '味方の上限', dmg: '威力' },
      lv: [{ rate: 0.2, n: 4, dmg: 4, ap: 0.55, army: 1.5 }, { rate: 0.25, n: 5, dmg: 4, ap: 0.65, army: 1.5 }, { rate: 0.32, n: 7, dmg: 5, ap: 0.75, army: 1.5 }, { rate: 0.42, n: 10, dmg: 6, ap: 0.9, army: 1.5 }, { rate: 0.55, n: 13, dmg: 6, ap: 1, army: 1.5 }],
      evo: { rate: 1, n: 24, dmg: 10, ap: 1.1, army: 1.5 } },
    clone: { name: '影武者', icon: '影', line: 'summon', type: 'any', grow: 'steady', pair: 'bond', evoName: '影分身の術',
      desc: 'となりに分身が立ち、打った文字を一緒に撃つ',
      evoDesc: '分身が4人に。打つたびに4方向から撃つ',
      label: { n: '分身', dmg: '威力' },
      lv: [{ n: 1, dmg: 4, any: 0.22, army: 0.6 }, { n: 1, dmg: 6, any: 0.26, army: 0.6 }, { n: 2, dmg: 6, any: 0.26, army: 0.6 }, { n: 2, dmg: 6, any: 0.27, army: 0.6 }, { n: 2, dmg: 6, any: 0.3, army: 0.6 }],
      evo: { n: 4, dmg: 8, any: 0.35, army: 0.6 } },
  };

  // 合体：決まった2つがそろうと、1枠にまとまって新しい効果がつく。中身は world.js の「合体の効果」にある
  Dopa.UNIONS = {
    zap: { of: ['necro', 'bolt'], name: 'びりびりゾンビ', desc: '仲間から仲間へ電気が走り、あいだの敵を焼き続ける' },
    halo: { of: ['frost', 'orbit'], name: '結界オービット', desc: '活字の輪が広がり、ひとつひとつのまわりにも結界ができる' },
    redline: { of: ['laser', 'snipe'], name: '一刀両断の朱線', desc: '朱筆の狙撃が光線になり、線の上の敵をすべて撃ち抜く' },
    burst: { of: ['nova', 'mine'], name: '連鎖付箋', desc: '衝撃波が届いた付箋は、なくならずに何度でも爆発する' },
    bomber: { of: ['missile', 'sentry'], name: '爆撃ドローン', desc: '校正ドローンが、4発に1発ミサイルを撃つ' },
    sticky: { of: ['ram', 'mine'], name: '付箋ドローン', desc: '体当たりするたびに、その場で付箋が爆発する' },
    volley: { of: ['clone', 'shot'], name: '一斉射撃', desc: '分身も、打鍵弾と同じ数の弾を撃つ' },
    static: { of: ['bolt', 'orbit'], name: '帯電活字', desc: '活字が当たった敵から、雷が3体へ走る' },
    wail: { of: ['necro', 'nova'], name: '死者の大合唱', desc: '改行ノヴァを、仲間たちも一緒に放つ' },
    mirror: { of: ['clone', 'laser'], name: '影分身レーザー', desc: '分身も、それぞれ傍線レーザーを撃つ' },
    glue: { of: ['frost', 'missile'], name: '修正液ミサイル', desc: 'ミサイルが落ちた場所に、3秒間結界が残る' },
    mark: { of: ['ram', 'snipe'], name: '朱入れ急襲', desc: '朱筆で撃った敵にドローンが群がり、必ずクリティカルになる' },
  };
  Dopa.UNION_LV = 3;      // 合体に必要な、2つそれぞれのLv
  Dopa.UNION_MUL = 1.35;   // 合体した2つの威力

  // 強化（ステータスアイテム）：lv は Lv1〜5 の効果（足し込んだ合計）。plus は、1Lvごとにおまけで増える物攻・魔攻（進化の相手の武器に合わせてある）
  Dopa.PASSIVES = {
    haste: { name: 'ショートカット', icon: '短', line: 'speed', plus: ['ap', 4], desc: '雷とレーザーに必要な打鍵数が減る', label: '必要打鍵数', lv: [-12, -18, -22, -25, -27], grow: 'early', unit: '%' },
    tempo: { name: '早打ち', icon: '早', line: 'speed', desc: '打/分の一部を、物攻と魔攻の両方に足す', label: '打/分の反映', lv: [2, 4, 7, 12, 19], grow: 'late', unit: '%' },
    dopa: { name: '栄養ドリンク', icon: '飲', line: 'speed', plus: ['ad', 4], desc: 'ドパゲージが早くたまり、フィーバーも1秒ずつ延びる', label: 'ドパゲージ', lv: [15, 30, 45, 60, 75], grow: 'steady', unit: '%' },
    crit: { name: '太字', icon: '太', line: 'exact', plus: ['ad', 4], desc: 'クリティカルが出やすくなる', label: 'クリティカル率', lv: [10, 17, 22, 26, 29], grow: 'early', unit: '%' },
    area: { name: '拡大鏡', icon: '拡', line: 'exact', plus: ['ap', 4], desc: '衝撃波・爆発・結界が広がる', label: '攻撃範囲', lv: [10, 20, 30, 40, 50], grow: 'steady', unit: '%' },
    zone: { name: '集中線', icon: '集', line: 'exact', desc: '正確さの一部を、物攻と魔攻の両方に足す', label: '正確さの反映', lv: [5, 10, 18, 31, 50], grow: 'late', unit: '%' },
    hp: { name: '厚紙', icon: '厚', line: 'defend', plus: ['ad', 3], desc: '最大HPが増え、その場で30回復', label: '最大HP', lv: [35, 55, 70, 80, 90], grow: 'early', unit: '' },
    regen: { name: '推敲', icon: '推', line: 'defend', plus: ['ap', 4], desc: '文節を打ち終えるたびに回復', label: '文節ごとにHP', lv: [1, 2, 3, 5, 8], grow: 'late', unit: '' },
    guard: { name: 'バックスペース', icon: '戻', line: 'defend', plus: ['ad', 4], desc: 'ミスを帳消しにする（40打で1回ぶん戻る）', label: '帳消しの回数', lv: [1, 2, 3, 4, 5], grow: 'steady', unit: '回' },
    swift: { name: '早馬', icon: '馬', line: 'summon', plus: ['ad', 4], desc: '仲間が速く動き、ドローンの作り直しも早くなる', label: '仲間の速さ', lv: [20, 32, 40, 46, 50], grow: 'early', unit: '%' },
    crew: { name: '増員', icon: '員', line: 'summon', plus: ['ap', 4], desc: 'ドローンとよみがえった味方の上限が増える', label: '仲間の上限', lv: [1, 2, 3, 4, 5], grow: 'steady', unit: '体' },
    bond: { name: '号令', icon: '令', line: 'summon', desc: '仲間と分身の攻撃が強くなる', label: '仲間の攻撃', lv: [8, 18, 34, 60, 100], grow: 'late', unit: '%' },
    atk: { name: '筆圧', icon: '圧', line: null, stat: 'ad', desc: '物理攻撃力が上がる', label: '物攻', lv: [14, 28, 44, 61, 80], grow: 'steady', unit: '' },
    mag: { name: '濃い墨', icon: '墨', line: null, stat: 'ap', desc: '魔法攻撃力が上がる', label: '魔攻', lv: [14, 28, 44, 61, 80], grow: 'steady', unit: '' },
    pure: { name: '朱肉', icon: '印', line: null, desc: 'すべての攻撃に、防御で減らない確定ダメージを上乗せする', label: '確定ダメージ', lv: [5, 10, 15, 20, 26], grow: 'steady', unit: '%' },
    xp: { name: '速読', icon: '読', line: null, desc: 'レベルが上がりやすくなる', label: '経験値', lv: [22, 35, 44, 50, 54], grow: 'early', unit: '%' },
  };

  // 特別強化：宝箱だけで手に入る。攻撃・ステータスの枠は使わない。効果そのものは world.js の refresh() と apply() にある
  // max は重ねられる回数、w は出やすさ、label / from / add / unit は「引き直し 3 → 7回」の表示用
  Dopa.SPECIALS = {
    plan: { name: '合体の設計図', icon: '図', max: 2, w: 1.3, desc: '合体に必要なLvが1つ下がり、合体の相手が選択肢に出やすくなる', label: '合体に必要なLv', from: 3, add: -1, unit: '' },
    study: { name: 'ベストセラー', icon: '売', max: 3, w: 1.2, desc: 'もらえる経験値が増える', label: '経験値', from: 0, add: 35, unit: '%' },
    wide: { name: '編集会議', icon: '議', max: 2, w: 1.2, desc: 'レベルアップの選択肢が1枚増える', label: '選択肢', from: 3, add: 1, unit: '枚' },
    redraw: { name: '書き直し用紙', icon: '直', max: 3, w: 1.1, desc: 'レベルアップの引き直しが4回増える', label: '引き直し', from: 0, add: 4, unit: '回' },
    revive: { name: '再版決定', icon: '再', max: 2, w: 1.2, desc: 'やられても1度だけ、HP半分で復活して敵を吹き飛ばす', label: '復活', from: 0, add: 1, unit: '回' },
    color: { name: '巻頭カラー', icon: '巻', max: 10, w: 0.9, desc: '物攻と魔攻が、どちらも25%増える', label: '物攻・魔攻', from: 0, add: 25, unit: '%' },
    bold: { name: '倍角文字', icon: '倍', max: 2, w: 0.9, desc: '強化が一度に2段階上がりやすくなる', label: '2段階アップの確率', from: 13, add: 25, unit: '%' },
    major: { name: '専門誌', icon: '専', max: 3, w: 1, desc: 'いちばん伸ばしている系統に、まとめて4ポイント', label: '系統ポイント', from: 0, add: 4, unit: '' },
    cover: { name: '特装版', icon: '装', max: 3, w: 0.9, desc: '最大HPが増え、HPが全回復する', label: '最大HP', from: 0, add: 50, unit: '' },
    night: { name: '徹夜のノリ', icon: '夜', max: 2, w: 0.8, desc: 'ドパ解放が4秒長くなる。取ったときにゲージも満タン', label: 'ドパ解放', from: 0, add: 4, unit: '秒' },
    shelf: { name: '本棚の増設', icon: '棚', max: 2, w: 1.2, desc: '攻撃アイテムとステータスアイテムの枠が、1つずつ増える', label: 'アイテムの枠', from: 5, add: 1, unit: '枠' },
    solo: { name: '一本槍', icon: '槍', max: 1, w: 0.9, desc: '攻撃アイテムの枠が1つだけになる。残した1つは、ほかのLvを受け継ぎ、上限なしで強くなり続ける', label: 'Lvの上限', from: 5, add: 0, unit: '' },
    brawn: { name: '力こぶ', icon: '力', max: 2, w: 0.9, desc: '物攻と魔攻の伸びた分の50%を、最大HPにも足す', label: '最大HP', from: 0, add: 50, unit: '%' },
    vigor: { name: '元気百倍', icon: '元', max: 2, w: 0.9, desc: '最大HPの伸びた分の30%を、物攻と魔攻の両方に足す', label: '物攻・魔攻', from: 0, add: 30, unit: '%' },
    redpen: { name: '鬼の赤字', icon: '鬼', max: 2, w: 0.8, desc: 'ボスへのダメージが増え、盾を1枚多く割る', label: 'ボスへのダメージ', from: 0, add: 50, unit: '%' },
    // ここから下は対戦だけに出る（vs）。レベルアップでも宝箱でも出る
    watch: { name: 'ストップウォッチ', icon: '止', max: 8, w: 1, vs: true, desc: 'アイテムを選んでいるあいだ、敵と自分の時間が止まる。持っているほど長い', label: '止まる時間', from: 0, add: 3, unit: '秒' },
    finish: { name: 'とどめ', icon: '仕', max: 3, w: 1, vs: true, desc: '体力の低い相手に、敵を送りやすくなる', label: '弱った相手の狙いやすさ', from: 0, add: 250, unit: '%' },
    hide: { name: '隠密', icon: '忍', max: 4, w: 1, vs: true, desc: '物攻と魔攻が下がるかわりに、相手から狙われにくくなる', label: '物攻・魔攻', from: 0, add: -10, unit: '%' },
    lure: { name: 'かかってこいや', icon: '来', max: 4, w: 1, vs: true, desc: '物攻と魔攻が上がるかわりに、相手から狙われやすくなる', label: '物攻・魔攻', from: 0, add: 15, unit: '%' },
  };

  // 挑発と穏便：枠を使わず「敵の勢い」を1段ずつ上げ下げする。数字は1段あたりの増減
  Dopa.MOODS = {
    taunt: { name: '挑発', icon: '挑', step: 1, desc: '敵が増えて強くなるかわりに、経験値と攻撃力も増える' },
    calm: { name: '穏便', icon: '穏', step: -1, desc: '敵が減って弱くなるかわりに、経験値と攻撃力も減る' },
  };
  Dopa.HEAT = { min: -3, max: 5, count: 0.2, dmg: 0.15, xp: 0.2, atk: 0.1 };

  // ---- 対戦 ----
  // 妨害：強化カードのおまけ。そのカードを取った瞬間に相手へ届く。all は全員、ないものは1人だけ。sec は続く秒数
  Dopa.JAMS = {
    drunk: { name: '酩酊', icon: '酔', all: true, sec: 20, note: '全員の画面がゆがむ', desc: '相手の画面がゆがむ。自分のほうが速く打っているほど、大きくゆがむ' },
    dark: { name: '暗闇', icon: '闇', all: true, sec: 18, note: '全員の次の文字が見えにくい', desc: '相手が次に打つ文字が、墨にまぎれて見えにくくなる。自分の正確さが高いほど、見えにくい' },
    flip: { name: '線対称', icon: '反', all: true, sec: 15, note: '全員の画面が左右に反転', desc: '相手の画面が、鏡にうつしたように左右反対になる' },
    turn: { name: '点対称', icon: '逆', all: true, sec: 12, note: '全員の画面が上下左右に反転', desc: '相手の画面が半回転して、上下も左右もさかさまになる' },
    dream: { name: '夢見がち', icon: '夢', all: true, sec: 0, uses: 2, note: '全員のカードの表示がうそに', desc: '相手の次の2回のアイテム選びで、カードの表示がうそだらけになる' },
    lies: { name: '嘘八百', icon: '嘘', sec: 40, note: '1人のオウムがうそばかり', desc: '相手のオウムがうそばかり話し、うその知らせも画面に大きく出る' },
    tiger: { name: '金のトラ', icon: '虎', sec: 62, note: '1人に降参をすすめつづける', desc: '相手の背後に金のトラが降りてきて、ねぎらいながら、降参のしかたを何度もていねいに教える' },
    mirror: { name: 'リフレクター', icon: '鏡', sec: 0, self: true, note: '次の妨害をはね返す', desc: '次に自分が受ける妨害を、かけてきた相手にそのまま返す' },
  };
  // プレイヤーカラー。自然に出る敵は灰色なので、色つきの敵は「だれかから来た敵」と分かる
  Dopa.RIVALS = [['赤', '#ff4b4b'], ['青', '#4f8dff'], ['黄', '#ffd92e'], ['緑', '#3ddc6a'], ['桃', '#ff7ac8'], ['水', '#35e0e8'], ['橙', '#ff9330'], ['白', '#f5f2ea']];
  Dopa.VS = {
    minutes: [3, 5, 8],
    down: 10,        // デスタイマー（秒）
    cap: 150,        // 画面にたまる敵の限界
    spawn: 0.6,      // 自然に出る敵の量（送られてくるぶん、ひとり用より少ない）
    boss: 0.55,      // ボスの硬さ
    xp: 1.5,         // 経験値（試合が短いぶん、早く育つ）
    rewind: 0.25,    // ストップウォッチが1秒ごとに巻き戻る秒数
    gray: '#8f889e',
    // カードの種類ごとの出やすさ。この中ではどれも同じ確率で、育て方には左右されない
    deck: { weapon: 42, passive: 32, special: 20, mood: 6 },
    omake: 0.45,     // カードに、おまけの妨害が付く確率。相手が4人以上なら、届く量が増えすぎないように下げる
    daze: [0.9, 0.8], // 妨害を受けているCPUの、打つ速さと倒す速さ（倍）
  };
  // 対戦のCPUの強さ：[名前, 腕前の下限, 上限]。auto は人のスコアを追いかけて、接戦にする
  Dopa.VS.cpu = { auto: ['おまかせ', 0, 0.3], weak: ['よわい', -0.5, -0.3], normal: ['ふつう', 0.15, 0.45], strong: ['つよい', 0.8, 1.1] };
  // CPUの性格。pace 打つ速さ、miss ミスの多さ、jam 取ったカードに妨害が付いている確率、kill 倒す速さ、tough 打たれ強さ、hide 狙われにくさ
  Dopa.CPUS = [
    { name: 'コピペ太', note: 'ふつう', pace: 1, miss: 1, jam: 0.25, kill: 1, tough: 1, hide: 0 },
    { name: 'フォン子', note: '速い', pace: 1.35, miss: 3, jam: 0.25, kill: 1.05, tough: 0.9, hide: 0 },
    { name: 'タブ之助', note: 'がんじょう', pace: 0.85, miss: 1, jam: 0.2, kill: 0.92, tough: 1.9, hide: 0 },
    { name: 'シフト丸', note: '妨害ずき', pace: 1, miss: 1, jam: 0.5, kill: 0.92, tough: 1, hide: 0 },
    { name: 'カナ美', note: '正確', pace: 0.9, miss: 0.15, jam: 0.25, kill: 1.02, tough: 1.1, hide: 0 },
    { name: 'エンター坊', note: '攻撃的', pace: 1.15, miss: 1.6, jam: 0.25, kill: 1.12, tough: 0.6, hide: 0 },
    { name: 'デリ男', note: 'かくれ上手', pace: 1, miss: 1, jam: 0.25, kill: 0.96, tough: 1, hide: 1 },
  ];
  Dopa.SOLO_STEP = 0.5;  // 一本槍：Lv5を超えたぶん、1Lvごとに増える威力
  Dopa.JACKPOT = 0.15;    // 宝箱が大当たり（2つ選べる）になる確率
  Dopa.REROLLS = 3;       // はじめから使える引き直し

  Dopa.MAX_LV = 5;
  Dopa.SLOTS = 5; // 攻撃・ステータスそれぞれの枠

  // 敵は「文字化け」。sides は枠の角数。ar は物防、mr は魔防（100で、その種類のダメージが半分になる）
  Dopa.ENEMIES = {
    drone: { hp: 14, r: 19, spd: 44, dmg: 8, xp: 1, color: '#ff3d8b', sides: 6, glyphs: '縺繧繝' },
    swift: { hp: 9, r: 13, spd: 92, dmg: 5, xp: 1, color: '#f4ff3a', sides: 3, glyphs: 'ｱｶｻ', frail: true },
    weaver: { hp: 28, r: 18, spd: 60, dmg: 8, xp: 2, color: '#35d0ff', sides: 4, glyphs: '譁蟄', mr: 45 },
    tank: { hp: 130, r: 32, spd: 27, dmg: 20, xp: 6, color: '#ff9a2e', sides: 8, glyphs: '鬯驛', ar: 70, mr: 10 },
    splitter: { hp: 56, r: 25, spd: 38, dmg: 10, xp: 3, color: '#3dffa2', sides: 5, glyphs: '蛻髮', ar: 15, mr: 15 },
    mini: { hp: 10, r: 12, spd: 72, dmg: 4, xp: 1, color: '#3dffa2', sides: 5, glyphs: 'ﾂﾃ', frail: true },
    shooter: { hp: 42, r: 20, spd: 42, dmg: 8, xp: 3, color: '#b7a6ff', sides: 4, glyphs: '�', ar: 10, mr: 30 },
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
    { name: '第一稿', mix: { drone: 10, swift: 2 }, boss: { name: '脱字ゴーレム', glyph: '脱', color: '#ff9a2e', ar: 45, mr: 0 } },
    { name: '第二稿', mix: { drone: 8, swift: 4, weaver: 5 }, boss: { name: '誤変換キメラ', glyph: '誤', color: '#35d0ff', ar: 0, mr: 45 } },
    { name: '第三稿', mix: { drone: 6, weaver: 4, splitter: 4, tank: 1.2, swift: 3 }, boss: { name: '文字化ケルベロス', glyph: '化', color: '#3dffa2', ar: 35, mr: 35 } },
    { name: '第四稿', mix: { drone: 6, shooter: 3, splitter: 3, tank: 1.6, swift: 5 }, boss: { name: '二重敬語ハイドラ', glyph: '敬', color: '#b7a6ff', ar: 75, mr: 25 } },
    { name: '第五稿', mix: { weaver: 6, shooter: 3, tank: 2.4, splitter: 4, swift: 6 }, boss: { name: '句読点デーモン', glyph: '読', color: '#f4ff3a', ar: 25, mr: 75 } },
    { name: '最終稿', mix: { drone: 6, weaver: 5, shooter: 3, tank: 3, splitter: 5, swift: 7 }, boss: { name: '誤字王タイポン', glyph: '王', color: '#ff3d8b', final: true, ar: 60, mr: 60 } },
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
