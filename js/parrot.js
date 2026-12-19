// 気まぐれなアナウンサー、オウム。ほかの人の様子をしゃべる。ごくまれにうそをつき、「嘘八百」がかかると、うそばかりになる。
(() => {
  'use strict';
  const Dopa = (globalThis.Dopa ??= {});
  const { WEAPONS, PASSIVES, Versus, UI: { $, el, fmt } } = Dopa;

  const FIB = 0.04; // ふだん、うそをつく確率
  // 見たままの話。p は相手1人、s は全体（list: 順位順、me: 自分、total: 人数）。うそのときは、数字や名前を入れかえて渡す
  const FACTS = [
    p => `${p.name}がレベル${p.level}！ レベル${p.level}！`,
    p => `${p.name}、もうレベル${p.level}だって！ 育ちざかり！`,
    p => { const r = Math.round((p.hp / p.max) * 100); return p.down ? `${p.name}がのびてる！ いま、のびてる！` : r < 35 ? `${p.name}の体力、のこり${r}%！ チャンス、チャンス！` : r > 85 ? `${p.name}はピンピンしてる。体力${r}%！` : `${p.name}の体力は${r}%！ ぼちぼち！`; },
    p => `${p.name}、打/分${Math.round(p.spd)}！ ${p.spd > 200 ? '指、はやっ！' : 'マイペース！'}`,
    p => (p.kos ? `${p.name}はもう${p.kos}人たおしてる！ こわっ！` : `${p.name}はまだだれも倒してない。やさしい！`),
    p => (p.deaths ? `${p.name}、ここまで${p.deaths}回やられてる！` : `${p.name}、まだ一度もやられてない！`),
    (p, s) => `いまの1位は${s.list[0].name}！ 1位、1位！`,
    (p, s) => `1位と2位の差は${fmt(s.list[0].score - s.list[1].score)}点！`,
    (p, s) => `ビリは${s.list.at(-1).name}！ ビリビリ！`,
    (p, s) => `キミは${s.list.findIndex(x => x.id === s.me) + 1}位！ ${s.total}人中、${s.list.findIndex(x => x.id === s.me) + 1}位！`,
  ];
  const WILD = [
    () => 'キミの点数、半分になったよ！', () => 'のこり3秒！ のこり3秒！', () => '全員、キミをねらってる！', p => `${p.name}が降参した！ ほんとだよ！`, () => 'いまの敵、味方だったのに！', p => `${p.name}の正体は、じつはボク！`,
    () => '次のキー、ほんとは「ぬ」だよ！', () => 'ボスが3体くる！ 3体！', () => '今日はもう終わり！ 解散、解散！', p => `${p.name}が「必殺の消しゴム」を取った！`, () => '敵にも家族がいるんだよ！', () => 'スペースを押すと、おやつが出るよ！',
  ];
  const CHAT = [
    'けさ、冠羽が3本ぬけたんだ', 'ヒマワリのたねは、2つぶ目がいちばんおいしい', 'Enterキーって、ちょっといばってない？', 'きのうの晩ごはん、思い出せる？ ボクはむり', 'オウムとインコのちがい、ボクもよく知らない', 'このマイク、じつは電源が入ってないんだ', 'カゴの中って、意外と落ち着くよ', '「ん」を10回打つと、んんんんんんんんんんだよ',
    'ボクのとなりの家のネコ、あいさつしないんだ', '止まり木は、ちょっと太いほうが好き', '実況って、のどがかわくね', '寝るときは片足なんだ。かっこいいでしょ', 'ボク、キーボードは打てない。羽だから', 'トラのおじさん、ふだんは無口だよ',
  ];
  const any = (list, rng) => list[(rng() * list.length) | 0];

  class Parrot {
    constructor(rng = Math.random) { this.rng = rng; this.news = []; this.last = ''; }
    // 取ったばかりのアイテムは、あとで話のたねにする
    got(id, name) { this.news = [...this.news.filter(n => n.id !== id), { id, name }].slice(-6); }
    // players: 全員の様子。wild: 嘘八百がかかっているか。返す lie は、話がうそかどうか
    say(players, me, wild = false) {
      const { rng } = this, on = players.filter(p => !p.gone), others = on.filter(p => p.id !== me);
      if (!others.length) return { text: any(CHAT, rng), lie: false };
      for (let i = 0; i < 8; i++) {
        const r = this.compose(on, others, me, wild);
        if (r.text !== this.last) { this.last = r.text; return r; }
      }
      return { text: any(CHAT, rng), lie: false };
    }
    compose(on, others, me, wild) {
      const { rng } = this;
      if (rng() < (wild ? 0.32 : 0.05)) return { text: any(CHAT, rng), lie: false };
      const lie = rng() < (wild ? 0.9 : FIB), p = any(others, rng);
      if (lie && wild && rng() < 0.45) return { text: any(WILD, rng)(p), lie };
      if (!lie && this.news.length && rng() < 0.4) {
        const n = this.news.splice((rng() * this.news.length) | 0, 1)[0], who = others.find(x => x.id === n.id);
        if (who) return { text: rng() < 0.5 ? `${who.name}が「${n.name}」を取った！ いいな、いいな！` : `${who.name}の新しい持ちもの、「${n.name}」！`, lie };
      }
      if (lie && rng() < 0.25) return { text: `${p.name}が「${any(Object.values({ ...WEAPONS, ...PASSIVES }), rng).name}」を取った！ いいな、いいな！`, lie };
      const list = Versus.standings(on);
      const fake = () => ({ ...p, level: p.level + 3 + ((rng() * 20) | 0), hp: p.hp / p.max > 0.5 ? p.max * 0.05 : p.max, down: !p.down && rng() < 0.3, spd: rng() < 0.5 ? p.spd * 4 + 300 : 7, kos: p.kos + 2 + ((rng() * 9) | 0), deaths: p.deaths + 2 + ((rng() * 6) | 0) });
      const s = { me, total: on.length, list: lie ? list.map(x => [rng(), { ...x, score: x.score * (1 + rng() * 5) }]).sort((a, b) => a[0] - b[0]).map(x => x[1]).sort((a, b) => (a.id === list[0].id) - (b.id === list[0].id)) : list };
      return { text: any(FACTS, rng)(lie ? fake() : p, s), lie };
    }
  }

  // ---- 画面の左下に立つオウム ----
  const SIZE = 104;
  class Perch {
    constructor(box) {
      this.box = box; this.cv = el('canvas'); this.bubble = el('p');
      this.cv.style.width = this.cv.style.height = `${SIZE}px`;
      box.replaceChildren(this.cv, this.bubble);
      this.reset();
    }
    reset() { this.talk = 0; this.show = 0; this.t = 0; this.wild = false; this.glee = 0; this.bubble.classList.remove('on'); }
    say(text, sec = 4.2, glee = false) {
      this.bubble.textContent = text; this.bubble.classList.remove('on'); void this.bubble.offsetWidth; this.bubble.classList.add('on');
      this.talk = Math.min(1.7, 0.4 + text.length * 0.05); this.show = sec; this.glee = glee ? sec : 0;
      Dopa.Audio.sfx.parrot(text.length, this.wild);
    }
    tick(dt) {
      this.t += dt; this.talk -= dt; this.glee -= dt;
      if (this.show > 0 && (this.show -= dt) <= 0) this.bubble.classList.remove('on');
      const d = Math.min(devicePixelRatio || 1, 2), g = this.cv.getContext('2d');
      if (this.cv.width !== Math.round(SIZE * d)) this.cv.width = this.cv.height = Math.round(SIZE * d);
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, this.cv.width, this.cv.height);
      g.setTransform(d * 0.49, 0, 0, d * 0.49, d * SIZE * 0.47, d * SIZE * 0.55);
      Dopa.Art.parrot(g, this.t, { talk: this.talk > 0 ? Math.abs(Math.sin(this.t * 19)) : 0, mood: this.wild ? 'lie' : this.glee > 0 ? 'glee' : 'plain' });
    }
  }

  Dopa.Parrot = Parrot;
  Dopa.Perch = Perch;
})();
