// 対戦の通信。PeerJS で、親（部屋を作った人）に全員がつながる。
(() => {
  'use strict';
  const Dopa = (globalThis.Dopa ??= {});
  const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', CODE_LEN = 5;
  const prefix = () => (Dopa.DEV ? 'dopa-typing-debug-' : 'dopa-typing-v1-'); // デバッグ中の人は、ふつうの部屋には入れない
  const CODE_RE = new RegExp(`^[${LETTERS}]{${CODE_LEN}}$`);
  const random = (n, rng = Math.random) => Array.from({ length: n }, () => LETTERS[Math.floor(rng() * LETTERS.length)]).join('');
  const newCode = rng => random(CODE_LEN, rng);
  const post = (conn, msg) => { if (conn?.open) try { conn.send(msg); } catch { /* 切れる寸前の相手には届かなくてよい */ } };

  // 待ち受けを開く。コードが使われていたら null、つながらなければ network を投げる
  const listen = code => new Promise((resolve, reject) => {
    const peer = new globalThis.Peer(prefix() + code, { debug: 0 });
    const fail = err => { clearTimeout(timer); peer.destroy(); if (err?.type === 'unavailable-id') resolve(null); else reject(new Error('network')); };
    const timer = setTimeout(fail, 12000);
    peer.once('error', fail);
    peer.once('open', () => { clearTimeout(timer); peer.off('error', fail); resolve(peer); });
  });

  async function host(handlers) {
    let peer = null, code = '', closed = false, count = 0;
    for (let i = 0; i < 5 && !peer; i++) peer = await listen(code = newCode());
    if (!peer) throw new Error('busy');
    const conns = new Map();
    peer.on('connection', conn => conn.once('open', () => {
      if (closed) { conn.close(); return; }
      const id = `g${++count}`;
      const leave = () => { if (conns.delete(id) && !closed) handlers.onLeave(id); };
      conns.set(id, conn);
      conn.on('data', msg => { if (!closed && conns.has(id)) handlers.onMessage(id, msg); });
      conn.on('close', leave);
      conn.on('error', leave);
      handlers.onJoin(id);
    }));
    // 案内役のサーバーとの接続が切れても、いまつながっている人とは続けられる
    peer.on('disconnected', () => setTimeout(() => { if (!closed && !peer.destroyed) peer.reconnect(); }, 2000));
    return {
      role: 'host', code,
      send(id, msg) { post(conns.get(id), msg); },
      all(msg, except) { for (const [id, conn] of conns) if (id !== except) post(conn, msg); },
      drop(id) { const conn = conns.get(id); setTimeout(() => conn?.close(), 300); },
      close() { closed = true; setTimeout(() => peer.destroy(), 300); },
    };
  }

  const join = (code, handlers) => new Promise((resolve, reject) => {
    const peer = new globalThis.Peer(`${prefix()}g-${random(12)}`, { debug: 0 });
    let conn = null, opened = false, closed = false;
    const fail = why => { if (opened || closed) return; closed = true; clearTimeout(timer); peer.destroy(); reject(new Error(why)); };
    const timer = setTimeout(() => fail('network'), 15000);
    const lost = () => { if (!opened) { fail('network'); return; } if (closed) return; closed = true; peer.destroy(); handlers.onClose(); };
    peer.on('error', err => fail(err?.type === 'peer-unavailable' ? 'notfound' : 'network'));
    peer.once('open', () => {
      conn = peer.connect(prefix() + code, { reliable: true });
      conn.on('data', msg => { if (opened && !closed) handlers.onMessage(msg); });
      conn.on('close', lost);
      conn.on('error', lost);
      conn.once('open', () => {
        if (closed) return;
        opened = true; clearTimeout(timer);
        resolve({ role: 'guest', code, send(msg) { post(conn, msg); }, close() { closed = true; setTimeout(() => peer.destroy(), 300); } });
      });
    });
  });

  Dopa.Net = { host, join, newCode, CODE_RE };
})();
