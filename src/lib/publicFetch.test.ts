import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import zlib from 'node:zlib';
import { fetchPublic } from './publicFetch.ts';

test('addresses that lead into private networks are refused, also after the name lookup', async () => {
  let asked = 0;
  const to = (...addresses: string[]) => async () => {
    asked += 1;
    return addresses.map((address) => ({ address, family: address.includes(':') ? 6 : 4 }));
  };
  for (const url of ['http://127.0.0.1/', 'http://2130706433/', 'http://[::1]/', 'http://[::ffff:10.0.0.1]/', 'http://localhost/', 'https://example.com:8080/', 'ftp://example.com/', 'https://u:p@example.com/', 'nonsense']) {
    await assert.rejects(fetchPublic(url, { resolve: to('93.184.216.34') }), /cannot be opened/, url);
  }
  assert.equal(asked, 0);
  // A public looking name can point anywhere. One bad address among good ones is enough to refuse.
  for (const ip of [['127.0.0.1'], ['169.254.169.254'], ['93.184.216.34', '10.0.0.5'], ['::ffff:127.0.0.1'], ['fd00::1'], []]) {
    await assert.rejects(fetchPublic('http://shop.example/', { resolve: to(...ip) }), /cannot be opened/, ip.join());
  }
  assert.equal(asked, 6);
});

test('redirects are checked again, large pages are cut, packed pages are read, and slow ones stop', async (t) => {
  const server = http.createServer((req, res) => {
    if (req.url === '/in') return res.writeHead(302, { Location: 'http://169.254.169.254/latest' }).end();
    if (req.url === '/loop') return res.writeHead(302, { Location: '/loop' }).end();
    if (req.url === '/moved') return res.writeHead(301, { Location: '/packed' }).end();
    if (req.url === '/packed') return res.writeHead(200, { 'Content-Encoding': 'gzip', 'Content-Type': 'text/html; charset=iso-8859-1' }).end(zlib.gzipSync(Buffer.from('caf\xe9', 'latin1')));
    if (req.url === '/bomb') return res.writeHead(200, { 'Content-Encoding': 'gzip' }).end(zlib.gzipSync(Buffer.alloc(50_000_000)));
    if (req.url === '/slow') return res.writeHead(200).write('a');
    return res.writeHead(404).end('no');
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address() as AddressInfo;
  // The checks forbid our own test server, so only the connection itself is moved there.
  const real = http.request;
  http.request = ((o: http.RequestOptions, cb: (res: http.IncomingMessage) => void) => real({ ...o, hostname: '127.0.0.1', port, lookup: undefined }, cb)) as typeof http.request;
  t.after(() => {
    http.request = real;
    server.close();
    server.closeAllConnections();
  });
  const get = (path: string, opts = {}) => fetchPublic(`http://shop.example${path}`, opts);
  await assert.rejects(get('/in'), /cannot be opened/);
  await assert.rejects(get('/loop'), /keeps forwarding/);
  await assert.rejects(get('/slow', { timeoutMs: 200 }), /too long/);
  const moved = await get('/moved');
  assert.deepEqual([moved.url, moved.status, moved.body], ['http://shop.example/packed', 200, 'café']);
  assert.equal((await get('/bomb', { maxBytes: 1000 })).body.length, 1000);
  assert.equal((await get('/none')).status, 404);
});
