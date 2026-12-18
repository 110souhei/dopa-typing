// アイテムの見せ方。レベルアップのカード、持ちもの一覧、図鑑。
// 攻撃アイテムは「四角・塗り」、ステータスアイテムは「丸・枠だけ」で、色は系統を表す。
// 宝箱の特別強化は「金の六角形」。枠を使わないので、持ちものとは別の行に並べる。
(() => {
  'use strict';
  const Dopa = (globalThis.Dopa ??= {});
  const { WEAPONS, PASSIVES, SPECIALS, FUSE_MUL, LINES, COMMON, RANK_AT, RANK_NAME, MAX_LV, WEAPON_SLOTS, PASSIVE_SLOTS, GROWS, Preview, UI: { $, el, store, save } } = Dopa;

  const KIND = { atk: '攻撃アイテム', sts: 'ステータスアイテム', aid: '補給', sp: '特別強化' }, GOLD = '#ffd84a';
  const line = k => LINES[k] || COMMON;
  const def = id => WEAPONS[id] || PASSIVES[id] || SPECIALS[id];
  const kindOf = id => (WEAPONS[id] ? 'atk' : PASSIVES[id] ? 'sts' : 'sp');

  const tint = (node, color) => { node.style.setProperty('--c', color); return node; };
  const cap = (kind, color, icon, ...kids) => tint(el('span', `cap ${kind}`, icon, ...kids), color);
  const lineTag = k => tint(el('span', 'linetag' + (LINES[k] ? '' : ' none'), line(k).name), line(k).color);
  const kindTag = kind => el('span', `kindtag ${kind}`, KIND[kind]);

  const stat = (key, v) => (key === 'slow' ? `${Math.round(v * 100)}%` : key === 'cd' ? `${v}秒` : key === 'every' ? `${v}打` : String(v));
  const passiveValue = (p, lv) => { const v = p.lv[lv - 1]; return `${v > 0 && p.unit !== '回' ? '+' : v < 0 ? '−' : ''}${Math.abs(v)}${p.unit}`; };
  const evoOf = (id, k) => (WEAPONS[id].evos ? WEAPONS[id].evos[k] : { name: WEAPONS[id].evoName, desc: WEAPONS[id].evoDesc, stat: WEAPONS[id].evo });

  // 特別強化の「いま → 取ると」。許可証と引き直しは、残っている数で見せる
  const STOCK = { fuse: 'fuseRights', redraw: 'rerolls' };
  function specialRow(id, lv, w) {
    const d = SPECIALS[id], was = STOCK[id] ? (w ? w[STOCK[id]] : 0) : d.from + d.add * (lv - 1);
    const show = v => `${d.from || d.unit === '回' ? '' : '+'}${v}${d.unit}`;
    return [d.label, was ? show(was) : '', show(was + d.add)];
  }
  // 選択肢 → 画面に出す内容
  function describe(c, w) {
    if (c.type === 'special') {
      const d = SPECIALS[c.id];
      return { kind: 'sp', line: c.line, color: GOLD, icon: d.icon, name: d.name, desc: d.desc, stack: c.lv, rows: [specialRow(c.id, c.lv, w)] };
    }
    if (c.type === 'heal') return { kind: 'aid', color: '#2fd45f', icon: '癒', name: '休憩', desc: 'HPを40回復', rows: [] };
    if (c.type === 'gauge') return { kind: 'aid', color: '#ff3d8b', icon: '服', name: '一服', desc: 'ドパゲージが満タンに', rows: [] };
    if (c.type === 'score') return { kind: 'aid', color: '#ffd84a', icon: '賞', name: '原稿料', desc: 'スコア +3,000', rows: [] };
    const d = def(c.id), kind = kindOf(c.id), old = c.lv - (c.step || 1), base = { kind, line: c.line, color: line(c.line).color, icon: d.icon };
    if (c.type === 'evolve') { const e = evoOf(c.id, c.line); return { ...base, name: e.name, desc: e.desc, evolve: true, from: d.name, rows: [] }; }
    if (kind === 'sts') return { ...base, name: d.name, desc: d.desc, lv: c.lv, old, rows: [[d.label, old ? passiveValue(d, old) : '', passiveValue(d, c.lv)]] };
    const now = d.lv[c.lv - 1], was = d.lv[old - 1];
    const rows = was ? Object.keys(d.label).filter(k => now[k] !== was[k]).map(k => [d.label[k], stat(k, was[k]), stat(k, now[k])]) : [];
    return { ...base, name: d.name, desc: d.desc, lv: c.lv, old, rows };
  }

  // 育ち方のグラフ。棒の高さがそのLvの強さ
  function growth(id, old, lv) {
    const d = def(id), p = d.lv.map(s => (d.power ? d.power(s) : Math.abs(s))), top = p[MAX_LV - 1];
    return el('span', 'growth', ...p.map((v, i) => Object.assign(el('i', i < old ? 'on' : i < lv ? 'new' : ''), { style: `height:${Math.max(9, (v / top) * 100)}%` })));
  }
  const growTag = id => Object.assign(el('span', `grow ${def(id).grow}`, GROWS[def(id).grow].name), { title: GROWS[def(id).grow].note });

  // 進化の条件。持っているかどうかも添える
  function evolveHint(c, w) {
    if (c.type === 'weapon') {
      if (c.id === 'shot') return `進化：Lv${MAX_LV}＋どれかの系統をランクIIに`;
      const p = WEAPONS[c.id].pair;
      return `進化：Lv${MAX_LV}＋「${PASSIVES[p].name}」${w.passives[p] ? '（所持中）' : ''}`;
    }
    if (c.type === 'passive') {
      const id = Object.keys(WEAPONS).find(k => WEAPONS[k].pair === c.id);
      return id ? `「${WEAPONS[id].name}」の進化に必要${w.weapons[id] ? '（所持中）' : ''}` : '';
    }
    return '';
  }
  function lineProgress(c, w) {
    if (!LINES[c.line] || (c.type === 'evolve' && c.id === 'shot')) return null;
    const pt = w.points[c.line], at = RANK_AT.find(n => n > pt), r = RANK_AT.indexOf(at);
    const add = c.step || 1;
    const s = at === undefined ? `${line(c.line).name} ランクIV 達成中` : pt + add >= at ? `${line(c.line).name}がランク${RANK_NAME[r + 1]}に上がる！` : `${line(c.line).name} ${pt} → ${pt + add}（ランク${RANK_NAME[r + 1]}まであと${at - pt}）`;
    return el('span', 'prog' + (pt + add >= at ? ' up' : ''), s);
  }
  function card(c, i, w, width = 290) {
    const d = describe(c, w);
    const b = tint(el('button', `card ${d.kind}${d.evolve ? ' evolve' : ''}${c.step === 2 ? ' lucky' : ''}${d.old ? ' have-it' : ''}`), d.color);
    b.type = 'button'; b.style.setProperty('--i', i);
    const rows = d.rows.length && el('span', 'rows', ...d.rows.map(([k, a, z]) => el('span', '', `${k} `, a ? el('s', '', a) : null, a ? ' → ' : null, el('b', '', z))));
    b.append(...[
      el('span', 'band', el('b', '', KIND[d.kind]), d.kind === 'aid' ? null : el('span', '', d.kind === 'sp' ? '枠を使わない' : line(d.line).name)),
      el('span', 'top', el('kbd', '', String(i + 1)), cap(d.kind, d.color, d.icon), el('span', '', el('b', 'name', d.name),
        el('small', 'tag', d.evolve ? `${d.from} が進化` : d.lv === 1 ? '新しく取る' : d.lv ? `Lv${d.old} → Lv${d.lv}` : d.stack > 1 ? `${d.stack}つ目` : '', c.step === 2 ? el('em', '', '2段階！') : null))),
      Preview.forChoice(c, w, width - 36), el('span', 'desc', d.desc), rows,
      d.lv ? el('span', 'growrow', growth(c.id, d.old, d.lv), growTag(c.id), el('small', '', GROWS[def(c.id).grow].note)) : null, el('span', 'foot', lineProgress(c, w), el('small', 'hint', evolveHint(c, w)))].filter(Boolean));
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
  // 合成した2つは1つにまとめて扱う：[['shot'], ['bolt', 'nova'], …]
  function groups(w, owned) {
    const ids = Object.keys(owned);
    return ids.filter((id, i) => !w.fused[id] || i < ids.indexOf(w.fused[id])).map(id => (w.fused[id] ? [id, w.fused[id]] : [id]));
  }
  function groupCap(w, ids, ...kids) {
    if (ids.length === 1) return ownedCap(w, ids[0], ...kids);
    const half = id => { const c = ownedCap(w, id); c.className = `half${w.evolved[id] ? ' evo' : ''}`; return c; };
    return el('span', `cap fused ${kindOf(ids[0])}`, ...ids.map(half), ...kids);
  }
  // 特別強化の一覧。許可証は使うと減るので、残りを数える。何も持っていなければ null
  function specials(w, names) {
    const num = id => (id === 'fuse' ? w.fuseRights : w.specials[id]), own = Object.keys(SPECIALS).filter(num);
    return own.length ? own.map(id => {
      const c = cap('sp', GOLD, SPECIALS[id].icon, num(id) > 1 && !names ? el('i', '', String(num(id))) : null);
      c.dataset.id = id;
      return names ? el('span', 'spitem', c, SPECIALS[id].name, num(id) > 1 ? el('b', '', `×${num(id)}`) : null) : c;
    }) : null;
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
          const lvOf = x => (x === pid ? (preview.type === 'evolve' ? '進化' : `${owned[x]}→${preview.lv}`) : w.evolved[x] ? '進化' : String(owned[x]));
          list.append(el('div', ids.includes(pid) ? 'hit' : '', groupCap(w, ids), el('span', 'n', ids.map(x => ownedName(w, x)).join('＋'), detail ? el('small', '', `合成：どちらも効果${FUSE_MUL}倍`) : null), el('b', 'l', ids.map(lvOf).join('＋'))));
          continue;
        }
        list.append(el('div', hit ? 'hit' : '', ownedCap(w, id), el('span', 'n', ownedName(w, id), detail ? el('small', '', evo ? evoOf(id, evo).desc : kind === 'sts' ? `${def(id).label} ${passiveValue(def(id), lv)}` : def(id).desc) : null),
          el('b', 'l', hit ? (preview.type === 'evolve' ? '進化' : lv ? `Lv${lv}→${preview.lv}` : '新しい') : evo ? '進化' : `Lv${lv}`)));
      }
      for (let i = sets.length; i < slots; i++) list.append(el('div', 'empty', cap(kind, '#59526a', ''), el('span', 'n', '空き')));
      return el('section', '', el('h3', '', kindTag(kind), el('small', '', `${w.slotsUsed(owned)} / ${slots}`)), list);
    };
    const lines = el('div', 'lines', ...Object.keys(LINES).map(k => {
      const L = LINES[k], pt = w.points[k], r = w.ranks[k], add = preview && preview.line === k && preview.id !== 'shot' ? preview.step || 1 : 0, max = RANK_AT.at(-1);
      const bar = el('span', 'bar', add ? Object.assign(el('i', 'add'), { style: `width:${Math.min(1, (pt + add) / max) * 100}%` }) : null, Object.assign(el('i'), { style: `width:${Math.min(1, pt / max) * 100}%` }),
        ...RANK_AT.slice(0, -1).map(n => Object.assign(el('u'), { style: `left:${(n / max) * 100}%` })));
      return tint(el('div', pt ? '' : 'zero', lineTag(k), el('b', 'r', r ? `ランク${RANK_NAME[r]}` : 'ランクなし'), bar, el('span', 'pt', RANK_AT[r] ? `${pt} / ${RANK_AT[r]}` : '最大'),
        el('small', '', r && detail ? `いま：${L.ranks[r - 1]}` : RANK_AT[r] ? `次：${L.ranks[r]}` : `いま：${L.ranks[r - 1]}`)), L.color);
    }));
    return el('div', 'holdings' + (detail ? ' detail' : ''), column('atk', w.weapons, WEAPON_SLOTS), column('sts', w.passives, PASSIVE_SLOTS),
      el('section', '', el('h3', '', el('span', 'kindtag', 'ビルドの系統'), el('small', '', 'そろえるほど強い')), lines),
      el('div', 'sprow', kindTag('sp'), ...(specials(w, true) || [el('small', '', '宝箱で手に入る。枠は使わない')])));
  }

  // ---- 図鑑 ----
  // 項目ID：武器・強化はそのまま、進化後は「id*」（打鍵弾だけ「shot*系統」）
  const evoKeys = id => (WEAPONS[id].evos ? Object.keys(LINES).map(k => `${id}*${k}`) : [`${id}*`]);
  const ALL = [...Object.keys(WEAPONS).flatMap(id => [id, ...evoKeys(id)]), ...Object.keys(PASSIVES), ...Object.keys(SPECIALS)];
  const found = () => ALL.filter(id => store.dex[id]?.n).length;
  // 手に入れたら記録する。初めてなら画面に出す名前を返す
  function record(c) {
    if (!def(c.id)) return null;
    const id = c.type === 'evolve' ? `${c.id}*${c.id === 'shot' ? c.line : ''}` : c.id, r = (store.dex[id] ??= { n: 0, lv: 0 }), fresh = !r.n;
    if (fresh || c.lv === 1 || c.type === 'evolve' || c.type === 'special') r.n++;
    r.lv = Math.max(r.lv, c.lv || 1);
    save();
    return fresh ? describe(c).name : null;
  }

  let sel = { item: 'shot' };
  function drawDex() {
    $('#dex .sub').textContent = `手に入れたアイテム ${found()} / ${ALL.length}`;
    const lines = [...Object.keys(LINES), null];
    $('#dex .dex-cols').replaceChildren(...lines.map(k => {
      const L = line(k), head = el('button', 'dex-line' + (sel.line === (k || 'common') ? ' on' : ''), el('b', '', k ? `${L.name}意識` : L.name), el('span', '', k ? L.motto : 'どの系統とも合う'));
      head.type = 'button'; head.onclick = () => pickDex({ line: k || 'common' });
      const tiles = set => Object.keys(set).filter(id => set[id].line === k).map(id => {
        const r = store.dex[id], evo = WEAPONS[id] && evoKeys(id).filter(e => store.dex[e]?.n).length, kind = kindOf(id);
        const b = el('button', 'tile' + (r ? '' : ' unknown') + (sel.item === id ? ' on' : ''), r ? cap(kind, L.color, def(id).icon) : cap(kind, '#6d6680', '？'),
          el('span', 'n', r ? def(id).name : '？？？', el('small', '', !r ? 'まだ持ったことがない' : evo ? `最高 Lv${r.lv}・進化${evoKeys(id).length > 1 ? ` ${evo}/3` : '済み'}` : `最高 Lv${r.lv}`)));
        b.type = 'button'; b.onclick = () => pickDex({ item: id });
        return b;
      });
      return tint(el('section', '', head, el('h3', '', kindTag('atk')), ...tiles(WEAPONS), el('h3', '', kindTag('sts')), ...tiles(PASSIVES)), L.color);
    }), el('section', 'dex-sp', el('h3', '', kindTag('sp'), el('small', '', '宝箱から1つ選べる。攻撃・ステータスの枠は使わない')), el('div', '', ...Object.keys(SPECIALS).map(id => {
      const r = store.dex[id], b = el('button', 'tile' + (r ? '' : ' unknown') + (sel.item === id ? ' on' : ''), cap('sp', r ? GOLD : '#6d6680', r ? SPECIALS[id].icon : '？'), el('span', 'n', r ? SPECIALS[id].name : '？？？', el('small', '', r ? `${r.n}回手に入れた` : 'まだ持ったことがない')));
      b.type = 'button'; b.onclick = () => pickDex({ item: id });
      return b;
    }))));
    Preview.clear();
    tint($('#dex .dex-detail'), line(sel.line || def(sel.item).line).color).replaceChildren(...(sel.line ? lineDetail(sel.line) : itemDetail(sel.item)));
  }
  function pickDex(s) { const at = $('#dex .dex-cols').scrollTop; sel = s; drawDex(); $('#dex .dex-cols').scrollTop = at; ($('#dex .tile.on') || $('#dex .dex-line.on'))?.focus(); }
  function lineDetail(k) {
    if (k === 'common') return [el('h3', 'big', '共通'), el('p', '', 'どの系統でも使えるアイテムです。系統のポイントは増えません。'), el('p', '', '打鍵弾は、いちばん伸ばしている系統の色に染まり、その系統のランクの効果を受けます。進化先も系統で変わります。')];
    const L = LINES[k];
    return [el('h3', 'big', `${L.name}意識`), el('p', '', `${L.motto}。${L.how}。`), el('p', '', 'この系統のアイテムを1つ（1Lv）取るごとに1ポイント。たまるとランクが上がります。'),
      el('ol', 'ranks', ...L.ranks.map((t, i) => el('li', '', el('b', '', `${RANK_NAME[i + 1]}`), el('span', '', `${RANK_AT[i]}ポイント`), t)))];
  }
  function itemDetail(id) {
    const d = def(id), kind = kindOf(id), r = store.dex[id], tags = el('div', 'tags', kindTag(kind), kind === 'sp' ? null : lineTag(d.line));
    if (!r) return [tags, el('h3', 'big', '？？？'), el('p', '', `まだ手に入れていません。${kind === 'sp' ? '宝箱' : 'レベルアップ'}で手に入れると、ここに載ります。`)];
    if (kind === 'sp') return [tags, el('div', 'head', cap('sp', GOLD, d.icon), el('h3', 'big', d.name)), el('p', '', `${d.desc}。`), Preview.forDex(id, 312),
      el('p', '', id === 'fuse' ? '攻撃どうし、ステータスどうしで合成できます。合成したあとも、それぞれ強化や進化ができます。すぐ使わず、レベルアップの画面で使うこともできます。' : `1つにつき ${d.label} +${d.add}${d.unit}。`), el('p', 'count', `重ねられる数 ${d.max}つ・手に入れた回数 ${r.n}回`)];
    const out = [tags, el('div', 'head', cap(kind, line(d.line).color, d.icon), el('h3', 'big', d.name)), el('p', '', `${d.desc}。`), Preview.forDex(id, 312),
      el('span', 'growrow', growth(id, 0, r.lv), growTag(id), el('small', '', GROWS[d.grow].note))];
    const table = (cols, rows) => el('table', '', el('tr', '', ...cols.map(c => el('th', '', c))), ...rows.map(x => el('tr', '', ...x.map((v, i) => el(i ? 'td' : 'th', '', v)))));
    if (kind === 'sts') {
      out.push(table(['', d.label], Array.from({ length: MAX_LV }, (_, i) => [`Lv${i + 1}`, passiveValue(d, i + 1)])));
      const w = Object.keys(WEAPONS).find(x => WEAPONS[x].pair === id);
      if (w) out.push(el('p', '', `「${store.dex[w] ? WEAPONS[w].name : '？？？'}」の進化に必要です。`));
    } else {
      const keys = Object.keys(d.label), row = (name, s) => [name, ...keys.map(k => (s[k] === undefined ? '−' : s[k] >= 99 && k === 'pierce' ? '全部' : stat(k, s[k])))];
      out.push(table(['', ...keys.map(k => d.label[k])], [...d.lv.map((s, i) => row(`Lv${i + 1}`, s)), ...(d.evo && store.dex[id + '*'] ? [row('進化', d.evo)] : [])]));
      out.push(el('h4', '', `進化：Lv${MAX_LV}＋${id === 'shot' ? '系統ランクII以上' : `「${store.dex[d.pair] ? PASSIVES[d.pair].name : '？？？'}」`}`));
      for (const e of evoKeys(id)) {
        const k = e.split('*')[1] || d.line, got = store.dex[e], v = evoOf(id, k);
        out.push(tint(el('div', 'evoline' + (got ? '' : ' unknown'), cap('atk evo', got ? LINES[k].color : '#6d6680', got ? d.icon : '？'), el('span', '', el('b', '', got ? v.name : '？？？'), el('small', '', got ? v.desc : `${LINES[k].name}の進化先。まだ手に入れていません`))), LINES[k].color));
      }
    }
    out.push(el('p', 'count', `手に入れた回数 ${r.n}回・最高 Lv${r.lv}`));
    return out;
  }

  Dopa.Items = { describe, card, holdings, specials, groups, groupCap, kindTag, cap, ownedCap, ownedName, lineTag, line, kindOf, record, drawDex, found, total: ALL.length };
})();
