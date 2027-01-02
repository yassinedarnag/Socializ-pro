/**
 * Opens web pages whose address a customer typed in. Our server can reach private systems that
 * customers cannot, so the address is checked where it really leads: at the moment of connecting,
 * after the name was looked up, and again for every redirect.
 */
import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import type { LookupFunction } from 'node:net';
import zlib from 'node:zlib';
import { HttpError } from '../middleware/security.ts';
import { isPrivateOrUnsafeHost } from '../utils/ragEngine.ts';

const USER_AGENT = 'MultiverseAdvanceBot/1.0';
const refused = () => new HttpError(422, 'This address cannot be opened. Use the public address of your website.');

type Resolve = (host: string) => Promise<Array<{ address: string; family: number }>>;
const resolveName: Resolve = (host) => dns.promises.lookup(host, { all: true });

export interface PublicResponse {
  /** Where the redirects ended. */
  url: string;
  status: number;
  contentType: string;
  robotsHeader: string;
  body: string;
  /** The same answer, not turned into text. */
  bytes: Buffer;
  ms: number;
}

interface FetchOptions {
  timeoutMs?: number;
  maxBytes?: number;
  resolve?: Resolve;
  /** Sends this instead of asking for a page. The answer may not forward us elsewhere. */
  json?: unknown;
}

/** Follows up to 4 redirects. Throws an HttpError that can be shown to the customer. */
export async function fetchPublic(address: string, opts: FetchOptions = {}): Promise<PublicResponse> {
  const { timeoutMs = 8000, maxBytes = 1_500_000, resolve = resolveName, json } = opts;
  const started = Date.now();
  let url = parse(address);
  for (let hop = 0; hop <= 4; hop += 1) {
    const left = timeoutMs - (Date.now() - started);
    if (left <= 0) throw new HttpError(422, 'The website took too long to answer.');
    const res = await requestOnce(url, left, maxBytes, resolve, json === undefined ? undefined : JSON.stringify(json));
    if (!res.location || json !== undefined) return { url: url.href, status: res.status, contentType: res.contentType, robotsHeader: res.robotsHeader, body: res.body, bytes: res.bytes, ms: Date.now() - started };
    url = parse(res.location, url);
  }
  throw new HttpError(422, 'The website keeps forwarding to another address.');
}

function parse(address: string, base?: URL): URL {
  let url: URL;
  try {
    url = new URL(address, base);
  } catch {
    throw refused();
  }
  // Only the usual web ports, so nobody can use this to look for other services.
  if (!['http:', 'https:'].includes(url.protocol) || url.port || url.username || url.password || isPrivateOrUnsafeHost(url.hostname)) throw refused();
  return url;
}

function requestOnce(url: URL, timeoutMs: number, maxBytes: number, resolve: Resolve, payload?: string) {
  return new Promise<{ location: string; status: number; contentType: string; robotsHeader: string; body: string; bytes: Buffer }>((done, fail) => {
    // Checking inside the lookup means that the checked address is the one that gets used.
    const lookup: LookupFunction = (host, options, callback) => {
      resolve(host).then(
        (found) => {
          if (found.length === 0 || found.some((a) => isPrivateOrUnsafeHost(a.address))) callback(refused() as NodeJS.ErrnoException, '', 0);
          else if (options.all) callback(null, found);
          else callback(null, found[0].address, found[0].family);
        },
        (err) => callback(err, '', 0),
      );
    };
    const end = (err: unknown) => {
      clearTimeout(timer);
      req.destroy();
      fail(friendly(err));
    };
    const timer = setTimeout(() => end(new HttpError(422, 'The website took too long to answer.')), timeoutMs);
    const req = (url.protocol === 'https:' ? https : http).request(
      { hostname: url.hostname.replace(/^\[|\]$/g, ''), path: url.pathname + url.search, method: payload === undefined ? 'GET' : 'POST', lookup, agent: false, headers: { Host: url.host, 'User-Agent': USER_AGENT, Accept: 'text/html,text/plain,application/xml;q=0.9,*/*;q=0.5', 'Accept-Encoding': 'gzip, br', ...(payload !== undefined && { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }) } },
      (res) => {
        const status = res.statusCode ?? 0;
        const contentType = String(res.headers['content-type'] ?? '').toLowerCase();
        const answer = { location: '', status, contentType, robotsHeader: String(res.headers['x-robots-tag'] ?? '').toLowerCase(), body: '', bytes: Buffer.alloc(0) };
        if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
          clearTimeout(timer);
          req.destroy();
          return done({ ...answer, location: res.headers.location });
        }
        const encoding = res.headers['content-encoding'];
        const stream = encoding === 'gzip' ? res.pipe(zlib.createGunzip()) : encoding === 'br' ? res.pipe(zlib.createBrotliDecompress()) : res;
        const chunks: Buffer[] = [];
        let size = 0;
        const finish = () => {
          clearTimeout(timer);
          const bytes = Buffer.concat(chunks).subarray(0, maxBytes);
          done({ ...answer, bytes, body: decode(bytes, contentType) });
          req.destroy();
        };
        res.on('error', end);
        stream.on('error', end);
        stream.on('data', (chunk: Buffer) => {
          chunks.push(chunk);
          size += chunk.length;
          if (size >= maxBytes) finish(); // the start of a page holds everything we look at
        });
        stream.on('end', finish);
      },
    );
    req.on('error', end);
    req.end(payload);
  });
}

function decode(bytes: Buffer, contentType: string): string {
  const name = /charset=["']?([\w-]+)/.exec(contentType)?.[1] ?? /<meta[^>]{0,200}charset=["']?([\w-]+)/i.exec(bytes.subarray(0, 2048).toString('latin1'))?.[1] ?? 'utf-8';
  try {
    return new TextDecoder(name).decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}

function friendly(err: unknown): HttpError {
  if (err instanceof HttpError) return err;
  const code = String((err as { code?: string })?.code ?? '');
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return new HttpError(422, 'We could not find a website at this address. Check the spelling.');
  if (/CERT|SSL|TLS|SELF_SIGNED|UNABLE_TO/.test(code)) return new HttpError(422, 'The security certificate of this website is not valid, so visitors see a warning. Ask your hosting company to renew it.');
  return new HttpError(422, 'We could not open this website. Try again later.');
}
