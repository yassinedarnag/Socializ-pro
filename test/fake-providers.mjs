import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';

// Loaded with --import into the server under test: sends Stripe and LinkedIn calls to the
// fake provider server in integration.test.ts and refuses every other outside host.
const realFetch = globalThis.fetch;
const fake = process.env.FAKE_PROVIDER_URL;
globalThis.fetch = (input, init) => {
  const url = new URL(String(input?.url ?? input));
  if (['api.stripe.com', 'www.linkedin.com', 'api.linkedin.com', 'graph.facebook.com', 'graph-video.facebook.com', 'api.resend.com', 'ai.example.com', 'cutout.example.com', 'voice.example.com', 'hooks.example.com'].includes(url.hostname)) {
    return realFetch(`${fake}/${url.hostname}${url.pathname}${url.search}`, init);
  }
  if (!['127.0.0.1', 'localhost'].includes(url.hostname)) return Promise.reject(new Error(`Blocked in tests: ${url.hostname}`));
  return realFetch(input, init);
};

// DNS records of made-up domains, as the fake server has them.
dns.promises.resolveTxt = async (name) => {
  const res = await realFetch(`${fake}/dns.test/${name}`);
  if (res.status !== 200) throw new Error('ENOTFOUND');
  return res.json();
};

// Customer websites are opened with http(s).request. Names ending in .site.test are pages of the fake server.
const realRequest = http.request;
const toFake = (options, onAnswer) => {
  const { hostname, path } = options;
  // Google sign-in: the Firebase emulator address of the server under test is the fake server.
  if (fake && path?.startsWith('/identitytoolkit.googleapis.com/')) return realRequest(options, onAnswer);
  if (!hostname?.endsWith('.site.test') && hostname !== 'api.gdeltproject.org') return realRequest('http://blocked-in-tests.invalid').destroy(new Error(`Blocked in tests: ${hostname}`));
  const { port } = new URL(fake);
  return realRequest({ ...options, protocol: 'http:', hostname: '127.0.0.1', port, lookup: undefined, path: `/${hostname}${path}` }, onAnswer);
};
https.request = toFake;
http.request = toFake;
