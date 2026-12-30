// Loaded with --import into the server under test: sends Stripe and LinkedIn calls to the
// fake provider server in integration.test.ts and refuses every other outside host.
const realFetch = globalThis.fetch;
const fake = process.env.FAKE_PROVIDER_URL;
globalThis.fetch = (input, init) => {
  const url = new URL(String(input?.url ?? input));
  if (['api.stripe.com', 'www.linkedin.com', 'api.linkedin.com', 'api.resend.com'].includes(url.hostname)) {
    return realFetch(`${fake}/${url.hostname}${url.pathname}${url.search}`, init);
  }
  if (!['127.0.0.1', 'localhost'].includes(url.hostname)) return Promise.reject(new Error(`Blocked in tests: ${url.hostname}`));
  return realFetch(input, init);
};
