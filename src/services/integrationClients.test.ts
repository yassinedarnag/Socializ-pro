import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  probeOpenSourceEndpoints,
  safeFetchWithRetry,
  signWebhookPayload,
  verifyWebhookSignature,
} from './integrationClients.ts';

describe('services/integrationClients', () => {
  it('signs and verifies HMAC-SHA256 webhook payloads over exact raw bytes', () => {
    const secret = 'test-webhook-secret-key';
    const raw = Buffer.from('{  "eventType": "invoice.paid", "amount": 500 }', 'utf8');
    const sig = signWebhookPayload(raw, secret);

    assert.match(sig, /^sha256=[a-f0-9]{64}$/);
    assert.equal(verifyWebhookSignature(raw, sig, secret), true);
    // Re-serialized JSON without extra whitespace must fail verification!
    const reserialized = JSON.stringify(JSON.parse(raw.toString('utf8')));
    assert.equal(verifyWebhookSignature(reserialized, sig, secret), false);
    assert.equal(verifyWebhookSignature(raw, sig, 'wrong-secret'), false);
    assert.equal(verifyWebhookSignature(raw, 'sha256=short', secret), false);
  });

  it('blocks private/loopback URLs on untrusted safeFetchWithRetry calls', async () => {
    await assert.rejects(() => safeFetchWithRetry('http://127.0.0.1:8080/internal'));
    await assert.rejects(() => safeFetchWithRetry('http://169.254.169.254/latest/meta-data/'));
    await assert.rejects(() => safeFetchWithRetry('file:///etc/passwd'));
  });

  it('retries transient HTTP 503 responses and returns on recovery', async () => {
    let calls = 0;
    const mockFetch = (async () => {
      calls += 1;
      if (calls === 1) return new Response('busy', { status: 503 });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch;

    const res = await safeFetchWithRetry(
      'https://example.com/webhook',
      { method: 'POST', body: '{}' },
      { maxRetries: 2, baseDelayMs: 50, fetchFn: mockFetch },
    );
    assert.equal(res.status, 200);
    assert.equal(calls, 2);
  });

  it('probes configured open-source endpoints cleanly without throwing on failures', async () => {
    const mockFetch = (async (url: string | URL | Request) => {
      if (String(url).includes('11434/api/tags')) return new Response('{"models":[]}', { status: 200 });
      throw new Error('ECONNREFUSED');
    }) as typeof fetch;

    const results = await probeOpenSourceEndpoints(
      {
        OLLAMA_BASE_URL: 'http://127.0.0.1:11434',
        WHISPER_BASE_URL: 'http://127.0.0.1:9000',
      } as NodeJS.ProcessEnv,
      mockFetch,
      500,
    );

    const ollama = results.find((r) => r.key === 'ollama');
    const whisper = results.find((r) => r.key === 'whisper');
    const tts = results.find((r) => r.key === 'tts');

    assert.equal(ollama?.configured, true);
    assert.equal(ollama?.reachable, true);
    assert.equal(whisper?.configured, true);
    assert.equal(whisper?.reachable, false);
    assert.equal(tts?.configured, false);
    assert.equal(tts?.reachable, false);
  });
});
