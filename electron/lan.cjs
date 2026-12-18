const http = require('node:http');
const os = require('node:os');
const { randomUUID } = require('node:crypto');

const privateIP = (ip) =>
  /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
function addresses() {
  const rank = (name) =>
    /virtual|vpn|wsl|vmware|vEthernet/i.test(name)
      ? 2
      : /wi-?fi|wlan|无线|ethernet|以太网/i.test(name)
        ? 0
        : 1;
  return Object.entries(os.networkInterfaces())
    .flatMap(([name, entries]) =>
      (entries || [])
        .filter(
          (x) => !x.internal && x.family === 'IPv4' && privateIP(x.address),
        )
        .map((x) => ({ name, ip: x.address })),
    )
    .sort((a, b) => rank(a.name) - rank(b.name));
}

// Only opaque encrypted packets pass through this HTTP relay.
function listen(ip, forward, port = 0) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(
      { requestTimeout: 8000, headersTimeout: 5000 },
      async (req, res) => {
        const fail = (status) => {
          res.writeHead(status, { Connection: 'close' });
          res.end();
        };
        if (
          !privateIP(req.socket.remoteAddress) ||
          req.method !== 'POST' ||
          req.url !== '/pair' ||
          req.headers['content-type']?.split(';')[0] !== 'application/json'
        )
          return fail(403);
        let body = '';
        try {
          req.setEncoding('utf8');
          for await (const chunk of req) {
            body += chunk;
            if (body.length > 4 * 1024 * 1024) return fail(413);
          }
          const { packet } = JSON.parse(body);
          if (typeof packet !== 'string') return fail(400);
          const reply = await forward(packet);
          if (!reply) return fail(401);
          res.writeHead(200, {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
          });
          res.end(JSON.stringify({ packet: reply }));
        } catch {
          fail(400);
        }
      },
    );
    server.maxConnections = 6;
    server.setTimeout(10000, (socket) => socket.destroy());
    server.once('error', reject);
    server.listen(port, ip, () => resolve(server));
  });
}

function registerLan(ipc, getWindow) {
  let server,
    opening = false;
  const pending = new Map();
  const allowed = (e) =>
    e.sender === getWindow()?.webContents &&
    e.senderFrame === e.sender.mainFrame;
  function stop() {
    server?.close();
    server?.closeAllConnections();
    server = undefined;
    for (const finish of pending.values()) finish(null);
  }
  ipc.handle('lan:addresses', (e) => (allowed(e) ? addresses() : []));
  ipc.handle('lan:stop', (e) => {
    if (allowed(e)) stop();
  });
  ipc.on('lan:reply', (e, id, body) => {
    if (allowed(e)) pending.get(id)?.(body);
  });
  ipc.handle('lan:start', async (e, ip) => {
    if (
      !allowed(e) ||
      opening ||
      server ||
      !addresses().some((x) => x.ip === ip)
    )
      throw Error('Unavailable');
    opening = true;
    try {
      server = await listen(
        ip,
        (packet) =>
          new Promise((resolve) => {
            const id = randomUUID();
            const timer = setTimeout(() => pending.get(id)?.(null), 4500);
            pending.set(id, (reply) => {
              clearTimeout(timer);
              pending.delete(id);
              resolve(reply);
            });
            e.sender.send('lan:request', id, packet);
          }),
      );
      if (e.sender.isDestroyed()) return stop();
      const cleanup = () => {
        e.sender.removeListener('did-start-loading', cleanup);
        e.sender.removeListener('destroyed', cleanup);
        stop();
      };
      e.sender.once('did-start-loading', cleanup);
      e.sender.once('destroyed', cleanup);
      server.once('close', () => {
        e.sender.removeListener('did-start-loading', cleanup);
        e.sender.removeListener('destroyed', cleanup);
      });
      return server.address().port;
    } finally {
      opening = false;
    }
  });
}
module.exports = { registerLan, listen, addresses };
