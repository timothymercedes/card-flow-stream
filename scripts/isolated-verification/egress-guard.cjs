// Isolated verification: this process may reach only the sandbox's own loopback services. Everything else is refused and logged.
const net = require('net'), dns = require('dns'), fs = require('fs');
const LOG = '/tmp/verify/egress.log';
const local = h => !h || h === 'localhost' || h === '::1' || h === '::' || h === '0.0.0.0' || /^127\./.test(h) || h === '::ffff:127.0.0.1';
const note = (kind, host, port) => { try { fs.appendFileSync(LOG, `${new Date().toISOString()} REFUSED ${kind} ${host}:${port ?? ''}\n`); } catch {} };
const origConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  let o = args[0]; if (Array.isArray(o)) o = o[0];
  let host, port;
  if (o && typeof o === 'object') { if (o.path) return origConnect.apply(this, args); host = o.host; port = o.port; }
  else if (typeof o === 'number') { port = o; host = typeof args[1] === 'string' ? args[1] : 'localhost'; }
  else if (typeof o === 'string') return origConnect.apply(this, args);
  if (local(host)) return origConnect.apply(this, args);
  note('connect', host, port);
  const err = Object.assign(new Error(`Isolated verification: outside connection refused (${host})`), { code: 'ECONNREFUSED' });
  process.nextTick(() => this.destroy(err));
  return this;
};
for (const name of ['lookup']) { const orig = dns[name];
  dns[name] = function (host, opts, cb) { if (typeof opts === 'function') { cb = opts; opts = {}; }
    if (local(host)) return orig.call(dns, host, opts, cb);
    note('dns', host); const e = Object.assign(new Error(`Isolated verification: lookup refused (${host})`), { code: 'ENOTFOUND' }); process.nextTick(() => cb(e)); };
}
const of = globalThis.fetch;
// Provider stand-ins: requests addressed to these services are answered by the loopback imitation (mock-providers.py), never by the service.
const STANDIN = process.env.ISO_STANDIN_URL || '';
const standinFor = h => !STANDIN ? null : h === 'api.easypost.com' ? '/easypost' : h === 'api.stripe.com' ? '/stripe' : /^easypost-files\./.test(h) ? '/files' : null;
globalThis.fetch = function (input, init) {
  let u; try { u = new URL(typeof input === 'string' ? input : input.url ?? String(input)); } catch { return of(input, init); }
  if (local(u.hostname.replace(/^\[|\]$/g, ''))) return of(input, init);
  const pre = standinFor(u.hostname);
  if (pre && /^http:\/\/127\.0\.0\.1:\d+$/.test(STANDIN)) {
    try { fs.appendFileSync(LOG, `${new Date().toISOString()} STANDIN ${(init && init.method) || (input && input.method) || 'GET'} ${u.hostname}${u.pathname}\n`); } catch {}
    const target = STANDIN + pre + u.pathname + u.search;
    return typeof input === 'string' || input instanceof URL ? of(target, init) : of(new Request(target, input), init);
  }
  note('fetch', `${(init && init.method) || 'GET'} ${u.hostname}${u.pathname}`);
  return Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('Isolated verification: outside request refused'), { code: 'ECONNREFUSED' }) }));
};
