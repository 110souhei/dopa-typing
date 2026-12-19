// アイテムの見せ方。レベルアップのカード、持ちもの一覧、図鑑。
// 攻撃アイテムは「四角・塗り」、ステータスアイテムは「丸・枠だけ」で、色は系統を表す。
// 宝箱の特別強化は「金の六角形」。枠を使わないので、持ちものとは別の行に並べる。
(() => {
  'use strict';
  const Dopa = (globalThis.Dopa ??= {});
  const { WEAPONS, PASSIVES, SPECIALS, MOODS, HEAT, JAMS, UNIONS, UNION_LV, UNION_MUL, STATS, TYPES, LINES, COMMON, RANK_AT, RANK_NAME, MAX_LV, SLOTS, GROWS, statAt, parts, Preview, UI: { $, el, store, save } } = Dopa;

  const KIND = { atk: '攻撃アイテム', sts: 'ステータスアイテム', aid: '補給', sp: '特別強化', un: '合体', jam: '妨害', mood: '敵の勢い' }, RED = '#ff5252', GOLD = '#ffd84a', BASE = '#a7a0b3';
  const line = k => LINES[k] || COMMON;
  const def = id => WEAPONS[id] || PASSIVES[id] || SPECIALS[id] || JAMS[id] || MOODS[id];
  const kindOf = id => (WEAPONS[id] ? 'atk' : PASSIVES[id] ? 'sts' : SPECIALS[id] ? 'sp' : JAMS[id] ? 'jam' : 'mood');

  const tint = (node, color) => { node.style.setProperty('--c', color); return node; };
  const cap = (kind, color, icon, ...kids) => tint(el('span', `cap ${kind}`, icon, ...kids), color);
  const lineTag = k => tint(el('span', 'linetag' + (LINES[k] ? '' : ' none'), line(k).name), line(k).color);
  const kindTag = kind => el('span', `kindtag ${kind}`, KIND[kind]);

  const stat = (key, v) => (key === 'pierce' && v >= 99 ? '全部' : key === 'slow' || key === 'rate' ? `${Math.round(v * 100)}%` : key === 'cd' ? `${v}秒` : key === 'every' ? `${v}打` : String(v));
  const styleName = k => LINES[k].style || `${LINES[k].name}意識`;
  const passiveValue = (p, lv) => { const v = p.lv[lv - 1]; return `${v > 0 && p.unit !== '回' ? '+' : v < 0 ? '−' : ''}${Math.abs(v)}${p.unit}`; };
  const plusValue = (p, lv) => `+${p.plus[1] * lv}`;
  const evoOf = (id, k) => (WEAPONS[id].evos ? WEAPONS[id].evos[k] : { name: WEAPONS[id].evoName, desc: WEAPONS[id].evoDesc, stat: WEAPONS[id].evo });

  // ---- 威力の見せ方 ----
  const ratioText = (k, v) => STATS[k].name + (k === 'army' ? `×${v}` : `${+(v * 100).toFixed(1)}%`);
  const ratioKeys = s => Object.keys(STATS).filter(k => s[k]);
  const ratios = s => el('span', 'ratios', ...ratioKeys(s).map(k => Object.assign(tint(el('span', '', ratioText(k, s[k])), STATS[k].color), { title: `${STATS[k].full}の反映率` })));
  const typeTag = t => tint(el('span', 'typetag', TYPES[t].name), TYPES[t].color);
  const sum = p => p.reduce((n, x) => n + x[1], 0);
  // 威力の内訳の棒：基礎・攻撃力・打鍵のステータスが、それぞれいくつ分か。px は棒の長さ
  function mixBar(p, st, px) {
    const all = sum(p);
    return el('span', 'mix', ...p.map(([k, v]) => {
      const name = k === 'base' ? '基礎' : k === 'any' ? STATS[st.ad >= st.ap ? 'ad' : 'ap'].name : STATS[k].name, n = String(Math.round(v)), room = (v / all) * px;
      const i = tint(el('i', '', room > 13 * (name.length + n.length * 0.6) + 4 ? name + n : room > n.length * 8 + 4 ? n : ''), k === 'base' ? BASE : STATS[k].color);
      i.style.flexGrow = v; i.title = `${name} ${n}`;
      return i;
    }));
  }
  // いまのステータスの一覧
  function statline(w) {
    const st = w.st, chip = (name, v, color) => tint(el('span', '', name, el('b', '', String(v))), color), n = k => chip(STATS[k].name, Math.round(st[k]), STATS[k].color);
    return el('span', 'stats', n('ad'), n('ap'), w.s.pure ? chip('確定', `+${Math.round(w.s.pure * 100)}%`, TYPES.true.color) : null, n('spd'), n('acc'), n('hp'), st.army ? n('army') : null, chip('クリティカル', `${Math.round(w.s.crit * 100)}%`, '#d9cfe6'));
  }

  // 特別強化の「いま → 取ると」。引き直しは、残っている数で見せる
  const STOCK = { redraw: 'rerolls' };
  function specialRow(id, lv, w) {
    if (id === 'solo') return ['Lvの上限', `Lv${MAX_LV}`, 'なし'];
    if (id === 'shelf' && w?.solo) return ['ステータスの枠', `${w.slots('sts')}枠`, `${w.slots('sts') + 1}枠`];
    if (w && id === 'brawn') { const hp = n => String(100 + w.bonus.hp + Math.round((w.bonus.atk * SPECIALS.brawn.add * n) / 100)); return ['最大HP', hp(lv - 1), hp(lv)]; } // いまの伸びから、実際にいくつ増えるかを出す
    if (w && id === 'vigor') { const atk = n => `+${Math.round((w.bonus.hp * SPECIALS.vigor.add * n) / 100)}`; return ['物攻・魔攻', lv > 1 ? atk(lv - 1) : '', atk(lv)]; }
    if (id === 'watch') return ['止まる時間', lv > 1 ? `${SPECIALS.watch.add * (lv - 1)}秒` : '', `${SPECIALS.watch.add * lv}秒`];
    const d = SPECIALS[id], was = STOCK[id] ? (w ? w[STOCK[id]] : 0) : d.from + d.add * (lv - 1);
    const show = v => `${v < 0 ? '−' : d.from || d.unit === '回' ? '' : '+'}${Math.abs(v)}${d.unit}`;
    return [d.label, was ? show(was) : '', show(was + d.add)];
  }
  // 敵の勢いが n のときの増減
  const heatRows = n => [['敵の数', 'count'], ['敵の攻撃', 'dmg'], ['経験値', 'xp'], ['攻撃力', 'atk']].map(([name, k]) => { const v = Math.round(HEAT[k] * n * 100); return [name, `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v)}%`]; });
  const aim = w => Math.pow(1.8, (w?.specials.lure || 0) - (w?.specials.hide || 0)); // 相手からの狙われやすさ
  const times = v => `×${v.toFixed(1)}`;
  // 選択肢 → 画面に出す内容
  function describe(c, w) {
    if (c.type === 'special') {
      const d = SPECIALS[c.id];
      return { kind: 'sp', line: c.line, color: GOLD, icon: d.icon, name: d.name, desc: d.desc, stack: c.lv, rows: [specialRow(c.id, c.lv, w), ...(c.id === 'hide' || c.id === 'lure' ? [['狙われやすさ', times(aim(w)), times(aim(w) * (c.id === 'lure' ? 1.8 : 1 / 1.8))]] : [])] };
    }
    if (c.type === 'jam') {
      const d = JAMS[c.id];
      return { kind: 'jam', color: RED, icon: d.icon, name: d.name, desc: d.desc, aim: d.self ? '自分を守る' : d.all ? '相手全員に' : '相手1人に', rows: d.sec ? [['続く時間', '', `${d.sec}秒`]] : d.self && w ? [['持っている数', w.mirrors ? `${w.mirrors}つ` : '', `${w.mirrors + 1}つ`]] : [] };
    }
    if (c.type === 'mood') {
      const d = MOODS[c.id], n = w?.heat || 0, was = heatRows(n), now = heatRows(n + d.step);
      return { kind: 'mood', color: COMMON.color, icon: d.icon, name: d.name, desc: d.desc, aim: `勢い ${n} → ${n + d.step}`, rows: now.map((r, i) => [r[0], n ? was[i][1].replace('%', '') : '', r[1]]) };
    }
    if (c.type === 'heal') return { kind: 'aid', color: '#2fd45f', icon: '癒', name: '休憩', desc: 'HPを40回復', rows: [] };
    if (c.type === 'gauge') return { kind: 'aid', color: '#ff3d8b', icon: '服', name: '一服', desc: 'ドパゲージが満タンに', rows: [] };
    if (c.type === 'score') return { kind: 'aid', color: '#ffd84a', icon: '賞', name: '原稿料', desc: 'スコア +3,000', rows: [] };
    if (c.type === 'union') {
      const U = UNIONS[c.id], power = (id, mul) => String(Math.round(sum(parts(w.weapon(id), w.st, w.boost(id))) * mul));
      return { kind: 'un', color: GOLD, union: U.of, name: U.name, desc: U.desc, evolve: true, rows: w ? U.of.map(id => [w.evolved[id] ? evoOf(id, w.evolved[id]).name : WEAPONS[id].name, power(id, 1), power(id, UNION_MUL)]) : [] };
    }
    const d = def(c.id), kind = kindOf(c.id), old = c.lv - (c.step || 1), base = { kind, line: c.line, color: line(c.line).color, icon: d.icon };
    if (kind === 'sts') return { ...base, name: d.name, desc: d.desc, lv: c.lv, old, rows: [[d.label, old ? passiveValue(d, old) : '', passiveValue(d, c.lv)], ...(d.plus ? [[STATS[d.plus[0]].name, old ? plusValue(d, old) : '', plusValue(d, c.lv)]] : [])] };
    const evolve = c.type === 'evolve', evo = evolve ? c.line : w?.evolved[c.id], v = evo ? evoOf(c.id, evo) : d;
    const base2 = { ...base, name: v.name, desc: v.desc, ...(evolve ? { evolve, from: d.name } : { lv: c.lv, old, evo }) };
    if (!w) return { ...base2, rows: [] };
    const lv = evolve ? w.weapons[c.id] : c.lv, now = statAt(c.id, lv, evo), was = evolve ? statAt(c.id, lv) : old ? statAt(c.id, old, evo) : null;
    const mix = parts(now, w.st, w.boost(c.id, lv)), before = was && sum(parts(was, w.st, w.boost(c.id, evolve ? lv : old)));
    const rows = Object.keys(d.label).filter(k => k === 'dmg' || (was && now[k] !== undefined && now[k] !== was[k])).map(k => (k === 'dmg' ? [d.label[k], was ? String(Math.round(before)) : '', String(Math.round(sum(mix)))] : [d.label[k], stat(k, was[k]), stat(k, now[k])]));
    return { ...base2, rows: rows.sort((a, b) => (b[0] === d.label.dmg) - (a[0] === d.label.dmg)), mix, stat: now, type: now.type || d.type };
  }

  // ステータスアイテムの育ち方のグラフ。棒の高さがそのLvの効果
  function growth(id, old, lv) {
    const p = def(id).lv.map(Math.abs), top = p[MAX_LV - 1];
    return el('span', 'growth', ...p.map((v, i) => Object.assign(el('i', i < old ? 'on' : i < lv ? 'new' : ''), { style: `height:${Math.max(9, (v / top) * 100)}%` })));
  }
  const growTag = id => Object.assign(el('span', `grow ${def(id).grow}`, GROWS[def(id).grow].name), { title: GROWS[def(id).grow][WEAPONS[id] ? 'ratio' : 'note'] });

  // 進化と合体の相手。持っているものは色つき、まだのものは薄く出す
  const mini = (id, has) => { const c = cap(kindOf(id), line(def(id).line).color, def(id).icon); c.classList.add('mini'); if (!has) c.classList.add('off'); c.title = def(id).name; return c; };
  function hints(c, w) {
    const out = [], add = (label, ids, owned, name) => { if (ids.length) out.push(el('span', '', label, ...ids.map(id => mini(id, owned[id])), name || null)); };
    if (c.type === 'weapon') {
      if (!w.evolved[c.id]) { if (c.id === 'shot') out.push(el('span', '', '進化：系統ランクII')); else add('進化', [WEAPONS[c.id].pair], w.passives, PASSIVES[WEAPONS[c.id].pair].name); }
      add('合体', w.partners(c.id), w.weapons);
    }
    if (c.type === 'passive') { const id = Object.keys(WEAPONS).find(k => WEAPONS[k].pair === c.id); if (id) add('進化に使う', [id], w.weapons, WEAPONS[id].name); }
    if (c.type === 'union') out.push(el('span', '', '合体のあとも、それぞれ強化できる'));
    return out.length ? el('small', 'hint', ...out) : null;
  }
  function lineProgress(c, w) {
    if (!LINES[c.line] || c.type === 'union' || (c.type === 'evolve' && c.id === 'shot')) return null;
    const pt = w.points[c.line], at = RANK_AT.find(n => n > pt), r = RANK_AT.indexOf(at);
    const add = c.step || 1;
    const s = at === undefined ? `${line(c.line).name} ランクIV 達成中` : pt + add >= at ? `${line(c.line).name}がランク${RANK_NAME[r + 1]}に上がる！` : `${line(c.line).name} ${pt} → ${pt + add}（ランク${RANK_NAME[r + 1]}まであと${at - pt}）`;
    return el('span', 'prog' + (pt + add >= at ? ' up' : ''), s);
  }
  function card(c, i, w, width = 290) {
    const d = describe(c, w);
    const b = tint(el('button', `card ${d.kind}${d.evolve ? ' evolve' : ''}${d.evo ? ' evolved' : ''}${c.step === 2 ? ' lucky' : ''}${d.old ? ' have-it' : ''}`), d.color);
    b.type = 'button'; b.style.setProperty('--i', i);
    const rows = d.rows.length && el('span', 'rows', ...d.rows.map(([k, a, z]) => el('span', '', `${k} `, a ? el('s', '', a) : null, a ? ' → ' : null, el('b', '', z))));
    const icon = d.union ? pairCap(d.union) : cap(d.kind, d.color, d.icon), tag = d.union ? '1枠にまとまる' : d.evolve ? `${d.from} が進化` : d.lv === 1 ? '新しく取る' : d.lv ? `Lv${d.old} → Lv${d.lv}` : d.stack > 1 ? `${d.stack}つ目` : d.aim || '';
    b.append(...[
      el('span', 'band', el('b', '', KIND[d.kind]), d.kind === 'aid' ? null : el('span', '', /^(sp|mood)$/.test(d.kind) ? '枠を使わない' : d.kind === 'jam' ? '取るとすぐ届く' : d.union ? '決まった組み合わせ' : line(d.line).name)),
      el('span', 'top', el('kbd', '', String(i + 1)), icon, el('span', '', el('b', 'name', d.name), el('small', 'tag', tag, d.type ? typeTag(d.type) : null, c.step === 2 ? el('em', '', '2段階！') : null))),
      Preview.forChoice(c, w, width - 36, innerHeight > 760 ? 108 : 96), el('span', 'desc', d.desc), rows,
      d.mix ? mixBar(d.mix, w.st, width - 36) : null,
      d.mix ? el('span', 'ratiorow', ratios(d.stat), growTag(c.id)) : d.lv ? el('span', 'growrow', growth(c.id, d.old, d.lv), growTag(c.id), el('small', '', GROWS[def(c.id).grow].note)) : null,
      el('span', 'foot', lineProgress(c, w), hints(c, w))].filter(Boolean));
    return b;
  }

  // ---- いまの持ちもの ----
  const ownedCap = (w, id, ...kids) => {
    const evo = WEAPONS[id] && w.evolved[id], k = def(id).line || (id === 'shot' ? w.main : null);
    const c = cap(kindOf(id), line(k).color, def(id).icon, ...kids);
    if (evo) c.classList.add('evo');
    c.dataset.id = id;
    return c;
  };
  const ownedName = (w, id) => (WEAPONS[id] && w.evolved[id] ? evoOf(id, w.evolved[id]).name : def(id).name);
  // 合体した2つは1つにまとめて扱う：[['shot'], ['necro', 'bolt'], …]
  function groups(w, owned) {
    const ids = Object.keys(owned);
    return ids.filter((id, i) => !w.fused[id] || i < ids.indexOf(w.fused[id])).map(id => (w.fused[id] ? [id, w.fused[id]] : [id]));
  }
  function groupCap(w, ids, ...kids) {
    if (ids.length === 1) return ownedCap(w, ids[0], ...kids);
    const half = id => { const c = ownedCap(w, id); c.className = `half${w.evolved[id] ? ' evo' : ''}`; return c; };
    return el('span', 'cap fused atk', ...ids.map(half), ...kids);
  }
  // 図鑑やカード用（持っていなくても描ける）
  const pairCap = (ids, off) => el('span', 'cap fused atk', ...ids.map(id => { const c = cap('atk', off ? '#6d6680' : line(WEAPONS[id].line).color, WEAPONS[id].icon); c.className = 'half'; return c; }));
  const unionOf = ids => Object.keys(UNIONS).find(k => UNIONS[k].of.every(id => ids.includes(id)));
  const groupName = (w, ids) => (ids.length > 1 ? UNIONS[unionOf(ids)].name : ownedName(w, ids[0]));
  // 特別強化の一覧。何も持っていなければ null
  function specials(w, names) {
    const num = id => w.specials[id], own = Object.keys(SPECIALS).filter(num);
    return own.length ? own.map(id => {
      const c = cap('sp', GOLD, SPECIALS[id].icon, num(id) > 1 && !names ? el('i', '', String(num(id))) : null);
      c.dataset.id = id;
      return names ? el('span', 'spitem', c, SPECIALS[id].name, num(id) > 1 ? el('b', '', `×${num(id)}`) : null) : c;
    }) : null;
  }
  // 敵の勢いと、持っているリフレクター
  function extras(w, names) {
    const list = [];
    if (w.heat) list.push(['mood', COMMON.color, w.heat > 0 ? MOODS.taunt : MOODS.calm, Math.abs(w.heat)]);
    if (w.mirrors) list.push(['jam', RED, JAMS.mirror, w.mirrors]);
    return list.map(([kind, col, d, n]) => { const c = cap(kind, col, d.icon, n > 1 && !names ? el('i', '', String(n)) : null); return names ? el('span', 'spitem', c, d.name, n > 1 ? el('b', '', `×${n}`) : null) : c; });
  }
  // preview: いま選ぼうとしているカード。取ったらどうなるかを重ねて見せる
  function holdings(w, { preview = null, detail = false } = {}) {
    const column = (kind, owned, slots) => {
      const sets = groups(w, owned), list = el('div', 'own');
      const pid = preview && ['weapon', 'passive', 'evolve'].includes(preview.type) && kindOf(preview.id) === kind ? preview.id : null;
      if (pid && !owned[pid]) sets.push([pid]);
      for (const ids of sets) {
        const id = ids[0], lv = owned[id] || 0, hit = id === pid, evo = kind === 'atk' && w.evolved[id];
        if (ids.length > 1) {
          const lvOf = x => (x === pid ? (preview.type === 'evolve' ? '進化' : `${owned[x]}→${preview.lv}`) : w.evolved[x] ? (w.solo ? `進化${owned[x]}` : '進化') : String(owned[x]));
          list.append(el('div', ids.includes(pid) ? 'hit' : '', groupCap(w, ids), el('span', 'n', groupName(w, ids), detail ? el('small', '', `${ids.map(x => `${ownedName(w, x)} 威力${Math.round(w.raw(x))}`).join('・')}。${UNIONS[unionOf(ids)].desc}`) : null), el('b', 'l', ids.map(lvOf).join('＋'))));
          continue;
        }
        list.append(el('div', hit ? 'hit' : '', ownedCap(w, id), el('span', 'n', ownedName(w, id), detail ? el('small', '', ...(kind === 'sts' ? [`${def(id).label} ${passiveValue(def(id), lv)}${def(id).plus ? `・${STATS[def(id).plus[0]].name} ${plusValue(def(id), lv)}` : ''}`] : [`威力 ${Math.round(w.raw(id))} ＝ 基礎${w.weapon(id).dmg}＋`, ratios(w.weapon(id))])) : null),
          el('b', 'l', hit ? (preview.type === 'evolve' ? '進化' : lv ? `Lv${lv}→${preview.lv}` : '新しい') : evo ? (w.solo ? `進化 Lv${lv}` : '進化') : `Lv${lv}`)));
      }
      for (let i = sets.length; i < slots; i++) { // 枠が増えたときは、空きを1行にまとめて高さをそろえる
        const rest = i >= SLOTS - 1 ? slots - i : 1;
        list.append(el('div', 'empty', cap(kind, '#59526a', ''), el('span', 'n', rest > 1 ? `空き ×${rest}` : '空き')));
        i += rest - 1;
      }
      return el('section', '', el('h3', '', kindTag(kind), el('small', '', kind === 'atk' && w.solo ? '一本槍：Lvの上限なし' : `${w.slotsUsed(owned)} / ${slots}`)), list);
    };
    const top = Object.keys(LINES).sort((a, b) => w.points[b] - w.points[a]).slice(0, 2); // 次のランクの説明は、伸ばしている2つだけ
    const lines = el('div', 'lines', ...Object.keys(LINES).map(k => {
      const L = LINES[k], pt = w.points[k], r = w.ranks[k], add = preview && preview.line === k && preview.id !== 'shot' ? preview.step || 1 : 0, max = RANK_AT.at(-1);
      const bar = el('span', 'bar', add ? Object.assign(el('i', 'add'), { style: `width:${Math.min(1, (pt + add) / max) * 100}%` }) : null, Object.assign(el('i'), { style: `width:${Math.min(1, pt / max) * 100}%` }),
        ...RANK_AT.slice(0, -1).map(n => Object.assign(el('u'), { style: `left:${(n / max) * 100}%` })));
      return tint(el('div', pt ? '' : 'zero', lineTag(k), el('b', 'r', r ? `ランク${RANK_NAME[r]}` : 'ランクなし'), bar, el('span', 'pt', RANK_AT[r] ? `${pt} / ${RANK_AT[r]}` : '最大'),
        !(add || (pt && (detail || top.includes(k)))) ? null : el('small', '', r && detail ? `いま：${L.ranks[r - 1]}` : RANK_AT[r] ? `次：${L.ranks[r]}` : `いま：${L.ranks[r - 1]}`)), L.color);
    }));
    return el('div', 'holdings' + (detail ? ' detail' : w.slots('sts') > SLOTS ? ' tall' : ''), column('atk', w.weapons, w.slots('atk')), column('sts', w.passives, w.slots('sts')),
      el('section', '', el('h3', '', el('span', 'kindtag', 'ビルドの系統'), el('small', '', 'そろえるほど強い')), lines),
      !detail && !specials(w) && !extras(w).length ? null : el('div', 'sprow', kindTag('sp'), ...(specials(w, true) || (extras(w).length ? [] : [el('small', '', '宝箱で手に入る。枠は使わない')])), ...extras(w, true)));
  }

  // ---- 図鑑 ----
  // 項目ID：武器・強化はそのまま、進化後は「id*」（打鍵弾だけ「shot*系統」）
  const evoKeys = id => (WEAPONS[id].evos ? Object.keys(LINES).map(k => `${id}*${k}`) : [`${id}*`]);
  const ALL = [...Object.keys(WEAPONS).flatMap(id => [id, ...evoKeys(id)]), ...Object.keys(UNIONS).map(k => `+${k}`), ...Object.keys(PASSIVES), ...Object.keys(MOODS), ...Object.keys(SPECIALS), ...Object.keys(JAMS)];
  const found = () => ALL.filter(id => store.dex[id]?.n).length;
  // 手に入れたら記録する。初めてなら画面に出す名前を返す
  function record(c) {
    if (c.type !== 'union' && !def(c.id)) return null;
    const id = c.type === 'union' ? `+${c.id}` : c.type === 'evolve' ? `${c.id}*${c.id === 'shot' ? c.line : ''}` : c.id, r = (store.dex[id] ??= { n: 0, lv: 0 }), fresh = !r.n;
    if (fresh || c.lv === 1 || /^(evolve|special|union|jam|mood)$/.test(c.type)) r.n++;
    r.lv = Math.max(r.lv, c.lv || 1);
    save();
    return fresh ? describe(c).name : null;
  }

  let sel = { item: 'shot' };
  // Lvのないアイテム（特別強化・敵の勢い・妨害）の見出し
  const tone = kind => ({ sp: GOLD, jam: RED, mood: COMMON.color }[kind]);
  function plainTile(id) {
    const r = store.dex[id], kind = kindOf(id), b = el('button', 'tile' + (r ? '' : ' unknown') + (sel.item === id ? ' on' : ''), cap(kind, r ? tone(kind) : '#6d6680', r ? def(id).icon : '？'), el('span', 'n', r ? def(id).name : '？？？', el('small', '', r ? `${r.n}回手に入れた` : 'まだ手に入れていない')));
    b.type = 'button'; b.onclick = () => pickDex({ item: id });
    return b;
  }
  function drawDex() {
    $('#dex .sub').textContent = `手に入れたアイテム ${found()} / ${ALL.length}`;
    const lines = [...Object.keys(LINES), null];
    $('#dex .dex-cols').replaceChildren(...lines.map(k => {
      const L = line(k), head = el('button', 'dex-line' + (sel.line === (k || 'common') ? ' on' : ''), el('b', '', k ? styleName(k) : L.name), el('span', '', k ? L.motto : 'どの系統とも合う'));
      head.type = 'button'; head.onclick = () => pickDex({ line: k || 'common' });
      const tiles = set => Object.keys(set).filter(id => set[id].line === k).map(id => {
        const r = store.dex[id], evo = WEAPONS[id] && evoKeys(id).filter(e => store.dex[e]?.n).length, kind = kindOf(id);
        const b = el('button', 'tile' + (r ? '' : ' unknown') + (sel.item === id ? ' on' : ''), r ? cap(kind, L.color, def(id).icon) : cap(kind, '#6d6680', '？'),
          el('span', 'n', r ? def(id).name : '？？？', el('small', '', !r ? 'まだ持ったことがない' : evo ? `Lv${r.lv}・進化${evoKeys(id).length > 1 ? ` ${evo}/${evoKeys(id).length}` : '済み'}` : `最高 Lv${r.lv}`)));
        b.type = 'button'; b.onclick = () => pickDex({ item: id });
        return b;
      });
      if (!k) { // 共通は数が少ないので横に並べる
        const guide = el('button', 'dex-line' + (sel.line === 'guide' ? ' on' : ''), el('b', '', 'ダメージのしくみ'), el('span', '', '威力の決まりかた'));
        guide.type = 'button'; guide.onclick = () => pickDex({ line: 'guide' });
        return tint(el('section', 'dex-sp', el('div', 'four', tint(guide, GOLD), head, ...tiles(WEAPONS), ...tiles(PASSIVES))), L.color);
      }
      return tint(el('section', '', head, el('h3', '', kindTag('atk')), ...tiles(WEAPONS), el('h3', '', kindTag('sts')), ...tiles(PASSIVES)), L.color);
    }), el('section', 'dex-sp', el('h3', '', kindTag('un'), el('small', '', `決まった2つを両方Lv${UNION_LV}にすると、レベルアップの選択肢に出る`)), el('div', '', ...Object.keys(UNIONS).map(k => {
      const U = UNIONS[k], r = store.dex['+' + k], b = el('button', 'tile' + (r ? '' : ' unknown') + (sel.union === k ? ' on' : ''), pairCap(U.of, !r), el('span', 'n', U.name, el('small', '', r ? `${r.n}回作った` : 'まだ作っていない')));
      b.type = 'button'; b.onclick = () => pickDex({ union: k });
      return b;
    }))), el('section', 'dex-sp', el('h3', '', kindTag('sp'), el('small', '', '宝箱から1つ選べる。攻撃・ステータスの枠は使わない')), el('div', '', ...Object.keys(SPECIALS).filter(id => !SPECIALS[id].vs).map(plainTile))),
    el('section', 'dex-sp', el('h3', '', kindTag('mood'), el('small', '', 'レベルアップで選べる。枠は使わず、上げ下げできる')), el('div', '', ...Object.keys(MOODS).map(plainTile))),
    el('section', 'dex-sp', el('h3', '', kindTag('jam'), el('small', '', '対戦だけに出る。相手への妨害と、対戦用の特別強化')), el('div', '', ...[...Object.keys(JAMS), ...Object.keys(SPECIALS).filter(id => SPECIALS[id].vs)].map(plainTile))));
    Preview.clear();
    tint($('#dex .dex-detail'), sel.union || sel.line === 'guide' ? GOLD : line(sel.line || def(sel.item).line).color).replaceChildren(...(sel.union ? unionDetail(sel.union) : sel.line ? lineDetail(sel.line) : itemDetail(sel.item)));
  }
  function pickDex(s) { const at = $('#dex .dex-cols').scrollTop; sel = s; drawDex(); $('#dex .dex-cols').scrollTop = at; ($('#dex .tile.on') || $('#dex .dex-line.on'))?.focus(); }
  // 攻撃力が低いときと高いときの威力を、内訳の棒で比べる
  const dexStats = atk => ({ ad: atk, ap: atk, any: atk, spd: 150, acc: 50, hp: 130, army: 5 });
  function compare(s) {
    const rows = [10, 100].map(a => [a, parts(s, dexStats(a))]), top = sum(rows[1][1]);
    return el('div', 'compare', ...rows.map(([a, p]) => { const b = mixBar(p, dexStats(a), 190 * sum(p) / top); b.style.width = `${(sum(p) / top) * 100}%`; return el('div', '', el('span', '', `攻撃力${a}`), el('span', 'track', b), el('b', '', String(Math.round(sum(p))))); }));
  }
  function guideDetail() {
    const row = (k, t) => tint(el('li', '', el('b', '', k === 'ad' || k === 'ap' ? `${STATS[k].full}（${STATS[k].name}）` : STATS[k].name), t), STATS[k].color), type = (k, t) => el('li', '', typeTag(k), t);
    return [el('h3', 'big', 'ダメージのしくみ'), el('p', '', '威力は、基礎の数字に「ステータス×反映率」を足したものです。たとえば「魔攻75%」なら、魔攻が40のとき威力が30増えます。'),
      el('h4', '', 'ステータス'), el('ul', 'guide', row('ad', `はじめは${Dopa.BASE_ATK}。レベルが上がるたびに${Dopa.GROW_ATK}増え、筆圧などで伸びる`), row('ap', '物攻と同じ。濃い墨などで伸びる'), row('spd', 'いま打っている速さ。速さの武器の威力になる'), row('acc', 'ノーミスで続けた打鍵数で、100まで。ミスすると半分になる。正確さの武器の威力になる'), row('hp', '守りの武器の威力になる'), row('army', '召喚の武器の威力になる（10体まで）')),
      el('p', '', '「攻撃力」と書いてある武器は、物攻と魔攻の高いほうを使います。'),
      el('h4', '', 'ダメージの種類'), el('ul', 'guide', type('phys', '物防の高い敵には減る。物防の高い敵は、枠が二重'), type('magic', '魔防の高い敵には減る。魔防の高い敵は、まわりに点線の輪'), type('true', 'どの敵にも減らずに通る')),
      el('h4', '', '早熟と大器晩成'), el('p', '', '早熟は基礎が高く、大器晩成は反映率が高い武器です。攻撃力が育つほど、大器晩成が追い抜きます。'),
      el('p', 'cmp', WEAPONS.orbit.name, growTag('orbit')), compare(WEAPONS.orbit.lv[4]), el('p', 'cmp', WEAPONS.laser.name, growTag('laser')), compare(WEAPONS.laser.lv[4])];
  }
  function unionDetail(k) {
    const U = UNIONS[k], r = store.dex['+' + k];
    return [el('div', 'tags', kindTag('un'), ...U.of.map(id => lineTag(WEAPONS[id].line))), el('div', 'head', pairCap(U.of), el('h3', 'big', U.name)), el('p', '', `${U.desc}。`), Preview.forUnion(k, 312),
      el('p', '', `「${WEAPONS[U.of[0]].name}」と「${WEAPONS[U.of[1]].name}」を両方Lv${UNION_LV}にすると、レベルアップの選択肢に出ます。`),
      el('p', '', `合体すると1枠にまとまり、2つとも威力が${UNION_MUL}倍になります。そのあとも、それぞれ強化と進化ができます。1つの武器が合体できる相手は1つだけです。`),
      el('p', 'count', r ? `作った回数 ${r.n}回` : 'まだ作っていません')];
  }
  function lineDetail(k) {
    if (k === 'guide') return guideDetail();
    if (k === 'common') return [el('h3', 'big', '共通'), el('p', '', 'どの系統でも使えるアイテムです。系統のポイントは増えません。'), el('p', '', '打鍵弾は、いちばん伸ばしている系統の色に染まり、その系統のランクの効果を受けます。進化先も系統で変わります。')];
    const L = LINES[k];
    return [el('h3', 'big', styleName(k)), el('p', '', `${L.motto}。${L.how}。`), el('p', '', 'この系統のアイテムを1つ（1Lv）取るごとに1ポイント。たまるとランクが上がります。'),
      el('ol', 'ranks', ...L.ranks.map((t, i) => el('li', '', el('b', '', `${RANK_NAME[i + 1]}`), el('span', '', `${RANK_AT[i]}ポイント`), t)))];
  }
  const SP_NOTE = {
    watch: '対戦では、1つ持った状態ではじまります。1つにつき3秒。止めていないあいだに、4秒で1秒ぶんずつ巻き戻ります。止まっていても、まわりの敵は増え続けます。',
    finish: '体力が6割を切った相手に、敵を送りやすくなります。体力が少ないほど効きます。',
    hide: '1つにつき、敵と妨害の届く相手に選ばれにくくなります（およそ半分）。かかってこいやと打ち消し合います。',
    lure: '1つにつき、敵と妨害の届く相手に選ばれやすくなります（1.8倍）。敵がたくさん来るので、経験値も集まります。隠密と打ち消し合います。',
    plan: `1つにつき、合体に必要なLvが1つ下がります（${UNION_LV} → ${UNION_LV - 1} → ${UNION_LV - 2}）。持っている攻撃アイテムの相手も、選択肢に出やすくなります。`,
    shelf: '1つにつき、攻撃とステータスの枠が1つずつ増えます。一本槍を持っていると、増えるのはステータスの枠だけです。',
    solo: `Lv${MAX_LV}を超えると、1Lvごとに威力が${Dopa.SOLO_STEP * 100}%ずつ上がります。進化したあとも上げられます。合体した2つは、まとめて残せます。打鍵弾を手放しても、Lv1の弾は撃てます。`,
    brawn: '伸びた分は、物攻と魔攻それぞれの、はじめの10から増えた分の合計です。たとえば物攻60・魔攻30なら70伸びているので、最大HPが35増えます。元気百倍で増えたぶんは数えません。',
    vigor: '伸びた分は、はじめの100から増えた分です。たとえば最大HP200なら、物攻と魔攻が30ずつ上がります。力こぶで増えたぶんは数えません。',
  };
  function itemDetail(id) {
    const d = def(id), kind = kindOf(id), r = store.dex[id], tags = el('div', 'tags', kindTag(kind), tone(kind) ? null : lineTag(d.line), r && kind === 'atk' ? typeTag(d.type) : null);
    if (!r) return [tags, el('h3', 'big', '？？？'), el('p', '', `まだ手に入れていません。${kind === 'jam' || d.vs ? '対戦' : kind === 'sp' ? '宝箱' : 'レベルアップ'}で手に入れると、ここに載ります。`)];
    if (kind === 'jam' || kind === 'mood') return [tags, el('div', 'head', cap(kind, tone(kind), d.icon), el('h3', 'big', d.name)), el('p', '', `${d.desc}。`), Preview.forDex(id, 312),
      ...(kind === 'jam' ? [el('p', '', d.self ? '1つにつき、1回返せます。' : `届く相手：${d.all ? '自分以外の全員' : 'だれか1人（くじで決まる）'}${d.sec ? `。${d.sec}秒続きます` : ''}。`)]
        : [el('p', '', `1回で勢いが1段${d.step > 0 ? '上がり' : '下がり'}、${heatRows(d.step).map(([n, v]) => `${n}が${v}`).join('、')}になります。勢いは${HEAT.min}から${HEAT.max}まで。`)]), el('p', 'count', `手に入れた回数 ${r.n}回`)];
    if (kind === 'sp') return [tags, el('div', 'head', cap('sp', GOLD, d.icon), el('h3', 'big', d.name)), el('p', '', `${d.desc}。`), Preview.forDex(id, 312),
      el('p', '', SP_NOTE[id] || `1つにつき ${d.label} +${d.add}${d.unit}。`), el('p', 'count', `重ねられる数 ${d.max}つ・手に入れた回数 ${r.n}回`)];
    const out = [tags, el('div', 'head', cap(kind, line(d.line).color, d.icon), el('h3', 'big', d.name)), el('p', '', `${d.desc}。`), Preview.forDex(id, 312),
      kind === 'atk' ? el('span', 'growrow two', growTag(id), el('small', '', GROWS[d.grow].ratio)) : el('span', 'growrow', growth(id, 0, Math.min(MAX_LV, r.lv)), growTag(id), el('small', '', GROWS[d.grow].note))];
    const table = (cols, rows) => el('table', '', el('tr', '', ...cols.map(c => el('th', '', c))), ...rows.map(x => el('tr', '', ...x.map((v, i) => el(i ? 'td' : 'th', '', v)))));
    if (kind === 'sts') {
      out.push(table(['', d.label, ...(d.plus ? [STATS[d.plus[0]].name] : [])], Array.from({ length: MAX_LV }, (_, i) => [`Lv${i + 1}`, passiveValue(d, i + 1), ...(d.plus ? [plusValue(d, i + 1)] : [])])));
      const w = Object.keys(WEAPONS).find(x => WEAPONS[x].pair === id);
      if (w) out.push(el('p', '', `「${store.dex[w] ? WEAPONS[w].name : '？？？'}」の進化に必要です。`));
    } else {
      const keys = Object.keys(d.label).filter(k => k !== 'dmg'), rk = ratioKeys(d.lv[0]), row = (name, s) => [name, String(s.dmg), ...rk.map(k => ratioText(k, s[k]).slice(STATS[k].name.length)), ...keys.map(k => (s[k] === undefined ? '−' : stat(k, s[k])))];
      out.push(compare(d.lv[MAX_LV - 1]), table(['', d.label.dmg === '威力' ? '基礎' : '基礎/秒', ...rk.map(k => STATS[k].name), ...keys.map(k => d.label[k])], [...d.lv.map((s, i) => row(`Lv${i + 1}`, s)), ...(d.evo && store.dex[id + '*'] ? [row('進化', d.evo)] : [])]));
      out.push(el('h4', '', `進化：Lv${MAX_LV}＋${id === 'shot' ? '系統ランクII以上' : `「${store.dex[d.pair] ? PASSIVES[d.pair].name : '？？？'}」`}`));
      for (const e of evoKeys(id)) {
        const k = e.split('*')[1] || d.line, got = store.dex[e], v = evoOf(id, k);
        out.push(tint(el('div', 'evoline' + (got ? '' : ' unknown'), cap('atk evo', got ? LINES[k].color : '#6d6680', got ? d.icon : '？'), el('span', '', el('b', '', got ? v.name : '？？？'), el('small', '', got ? v.desc : `${LINES[k].name}の進化先。まだ手に入れていません`))), LINES[k].color));
      }
    }
    if (kind === 'atk') out.push(el('h4', '', '合体'), ...Object.keys(UNIONS).filter(k => UNIONS[k].of.includes(id)).map(k => el('div', 'evoline', pairCap(UNIONS[k].of), el('span', '', el('b', '', UNIONS[k].name), el('small', '', `「${WEAPONS[UNIONS[k].of.find(x => x !== id)].name}」と。${UNIONS[k].desc}`)))));
    out.push(el('p', 'count', `手に入れた回数 ${r.n}回・最高 Lv${r.lv}`));
    return out;
  }

  Dopa.Items = { extras, describe, card, holdings, statline, specials, groups, groupCap, groupName, pairCap, kindTag, cap, ownedCap, ownedName, lineTag, line, kindOf, record, drawDex, found, total: ALL.length };
})();
