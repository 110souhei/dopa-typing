// デバッグ用：持ちものを好きなLvにする・手放す・取り消す。画面は知らない。
(() => {
  'use strict';
  const Dopa = (globalThis.Dopa ??= {});
  const { WEAPONS, PASSIVES, SPECIALS, UNIONS, LINES, HEAT, MAX_LV } = Dopa;

  const EVO = MAX_LV + 1; // 攻撃アイテムの、Lv5の次の段。進化をあらわす
  const FIELDS = ['weapons', 'passives', 'specials', 'evolved', 'unions', 'fused', 'lineBonus', 'solo', 'heat', 'mirrors'];
  const has = (set, id) => Object.hasOwn(set, id);
  const span = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const write = (bag, id, v) => { if (v > 0) bag[id] = v; else delete bag[id]; };

  const kind = id => (has(WEAPONS, id) ? 'atk' : has(PASSIVES, id) ? 'sts' : has(UNIONS, id) ? 'union' : id === 'heat' || id === 'mirrors' ? id : has(SPECIALS, id) ? 'sp' : null);
  // 選べる段。打鍵弾は手放せない
  function steps(id) {
    switch (kind(id)) {
      case 'atk': return span(id === 'shot' ? 1 : 0, EVO);
      case 'sts': return span(0, MAX_LV);
      case 'sp': return span(0, id === 'solo' ? 1 : SPECIALS[id].max);
      case 'union': return [0, 1];
      case 'heat': return span(HEAT.min, HEAT.max);
      case 'mirrors': return span(0, 3); // リフレクターの数。'mirror' は合体のID
      default: return [];
    }
  }
  // いまの段
  function at(w, id) {
    switch (kind(id)) {
      case 'atk': return w.evolved[id] ? EVO : Math.min(MAX_LV, w.weapons[id] || 0);
      case 'sts': return w.passives[id] || 0;
      case 'sp': return id === 'solo' ? +w.solo : w.specials[id] || 0;
      case 'union': return +!!w.unions[id];
      case 'heat': return w.heat;
      case 'mirrors': return w.mirrors;
      default: return 0;
    }
  }

  // 合体をばらす。武器はそのまま残る
  function split(w, id) {
    if (!w.unions[id]) return;
    delete w.unions[id];
    for (const x of UNIONS[id].of) delete w.fused[x];
  }
  const splitAll = (w, weapon) => { for (const id in w.unions) if (UNIONS[id].of.includes(weapon)) split(w, id); };

  const mark = w => ({ maxHp: w.maxHp, redraw: w.specials.redraw || 0, watch: w.specials.watch || 0 });
  // 持ちものを書きかえたあとの、つじつま合わせ。was は書きかえる前の mark
  function tidy(w, was, field = true) {
    w.rerolls = Math.max(0, w.rerolls + ((w.specials.redraw || 0) - was.redraw) * SPECIALS.redraw.add);
    w.held = clamp(w.held + ((w.specials.watch || 0) - was.watch) * SPECIALS.watch.add, 0, w.holdMax);
    if (field) { w.drones = []; w.mines = []; w.puddles = []; w.links = []; w.allies = w.allies.filter(a => w.weapons[a.kind]); } // 手放した武器が出したものを消す
    w.main = null;
    w.refresh();
    w.hp += Math.max(0, w.maxHp - was.maxHp);
    w.guard = Math.min(w.guard, Math.max(w.s.guard, 0));
  }

  function set(w, id, v) {
    const was = mark(w), k = kind(id), old = at(w, id), up = v > old;
    switch (k) {
      case 'atk': {
        const lv = w.weapons[id] || 0, keys = Object.keys(LINES);
        if (v <= 0) {
          if (id === 'shot') return;
          splitAll(w, id); delete w.weapons[id]; delete w.evolved[id];
        } else if (v >= EVO) { // 打鍵弾は、押すたびに進化の系統が変わる
          w.evolved[id] = WEAPONS[id].line || (w.evolved[id] ? keys[(keys.indexOf(w.evolved[id]) + 1) % keys.length] : w.main || keys[0]);
          w.weapons[id] = Math.max(lv, MAX_LV);
        } else if (w.solo && v === MAX_LV && lv >= MAX_LV) w.weapons[id] = lv + 1; // 一本槍は、上限なし
        else { w.weapons[id] = v; delete w.evolved[id]; }
        break;
      }
      case 'sts': write(w.passives, id, v); if (id === 'guard' && up) w.guard += v - old; break;
      case 'union':
        split(w, id);
        if (!v) break;
        for (const x of UNIONS[id].of) { splitAll(w, x); w.weapons[x] = Math.max(w.weapons[x] || 0, Dopa.UNION_LV); }
        w.unions[id] = true;
        { const [a, b] = UNIONS[id].of; w.fused[a] = b; w.fused[b] = a; }
        break;
      case 'sp':
        if (id === 'solo') {
          if (v && !w.solo) { const last = Object.keys(w.weapons).at(-1); w.goSolo([last, w.fused[last]].filter(Boolean)); }
          if (!v) { w.solo = false; for (const x in w.weapons) w.weapons[x] = Math.min(MAX_LV, w.weapons[x]); w.weapons.shot ??= 1; }
          break;
        }
        write(w.specials, id, v);
        if (id === 'major') for (let i = old; i !== v; i += up ? 1 : -1) { // 減らすときは、いちばん多く足した系統から
          const line = up ? w.main || Object.keys(LINES)[0] : Object.keys(w.lineBonus).sort((a, b) => w.lineBonus[b] - w.lineBonus[a])[0];
          if (line) write(w.lineBonus, line, (w.lineBonus[line] || 0) + (up ? 1 : -1) * SPECIALS.major.add);
        }
        if (id === 'night' && up) w.gauge = 130;
        break;
      case 'heat': w.heat = clamp(v, HEAT.min, HEAT.max); break;
      case 'mirrors': w.mirrors = Math.max(0, v); break;
      default: return;
    }
    tidy(w, was, k === 'atk' || k === 'union' || id === 'solo');
    if (id === 'cover' && up) w.hp = w.maxHp;
  }

  const take = w => structuredClone(Object.fromEntries(FIELDS.map(k => [k, w[k]])));
  function put(w, s) { const was = mark(w); Object.assign(w, structuredClone(s)); tidy(w, was); }
  const BARE = w => ({ weapons: { shot: 1 }, passives: {}, specials: w.vs ? { watch: 1 } : {}, evolved: {}, unions: {}, fused: {}, lineBonus: {}, solo: false, heat: 0, mirrors: 0 });
  const empty = w => put(w, BARE(w));
  // 系統をそろえた、育ちきった構成
  function build(w, line) {
    const of = set => Object.keys(set).filter(id => set[id].line === line), full = ids => Object.fromEntries(ids.map(id => [id, MAX_LV])), atk = of(WEAPONS).slice(0, 4);
    const sts = [...new Set([...atk.map(id => WEAPONS[id].pair), ...of(PASSIVES), 'atk', 'mag'])].filter(id => has(PASSIVES, id)).slice(0, 5);
    put(w, { ...BARE(w), weapons: full(['shot', ...atk]), passives: full(sts), evolved: Object.fromEntries(['shot', ...atk].map(id => [id, line])) });
    w.hp = w.maxHp;
  }

  // 取り消しの記録。save は、持ちものを変える直前に呼ぶ
  const same = (a, b) => !!a && JSON.stringify(a) === JSON.stringify(b);
  class History {
    constructor(max = 80) { this.max = max; this.reset(); }
    reset() { this.past = []; this.future = []; }
    save(w) {
      const s = take(w);
      if (same(this.past.at(-1), s)) return;
      this.past.push(s); this.future = [];
      if (this.past.length > this.max) this.past.shift();
    }
    move(w, from, to) {
      const now = take(w);
      while (same(from.at(-1), now)) from.pop();
      if (!from.length) return false;
      to.push(now); put(w, from.pop());
      return true;
    }
    undo(w) { return this.move(w, this.past, this.future); }
    redo(w) { return this.move(w, this.future, this.past); }
  }

  Dopa.Loadout = { kind, steps, at, set, take, put, empty, build, History };
})();
