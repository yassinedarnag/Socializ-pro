import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getBoundSecret, getPublicAppUrl, getWebhookSigningSecret, isOwnerEmail } from './env.ts';
import { isCustomerApiPath, isHiddenApiPath } from './features.ts';
import { validateExternalAiEndpoint } from '../utils/ragEngine.ts';

const env = (vars: Record<string, string>) => vars as unknown as NodeJS.ProcessEnv;

describe('secrets named by a workspace', () => {
  const e = env({
    SQL_PASSWORD: 'db',
    GROQ_KEY: 'gsk',
    WEBHOOK_SIGNING_ACME: 'whs',
    TENANT_SECRET_BINDINGS: 'GROQ_KEY@api.groq.com, OTHER@x.com',
  });

  it('releases a secret only to the exact host the operator approved', () => {
    assert.equal(getBoundSecret('GROQ_KEY', 'https://api.groq.com/openai/v1', e), 'gsk');
    for (const url of [
      'https://attacker.example/v1',
      'http://api.groq.com/v1',
      'https://api.groq.com.attacker.example/',
      'https://api.groq.com:8443/',
      'https://api.groq.com@attacker.example/',
      'nonsense',
    ]) {
      assert.equal(getBoundSecret('GROQ_KEY', url, e), '', url);
    }
    assert.equal(getBoundSecret('SQL_PASSWORD', 'https://api.groq.com/', e), '');
    assert.equal(getBoundSecret('GROQ_KEY', 'https://api.groq.com/', env({ GROQ_KEY: 'gsk' })), '');
  });

  it('limits webhook signing to dedicated variables', () => {
    assert.equal(getWebhookSigningSecret('WEBHOOK_SIGNING_ACME', e), 'whs');
    assert.equal(getWebhookSigningSecret('SQL_PASSWORD', e), '');
  });

  it('rejects internal addresses however they are written', () => {
    for (const host of ['[::ffff:7f00:1]', '[::1]', '[fd00::1]', '[fe80::1]', 'localhost.', 'a.localhost', '100.64.0.1', '169.254.169.254', '2130706433']) {
      assert.equal(validateExternalAiEndpoint(`https://${host}/v1`).ok, false, host);
    }
    assert.equal(validateExternalAiEndpoint('https://api.groq.com/openai/v1').ok, true);
  });
});

describe('access rules', () => {
  it('makes only listed, verified Google emails owners', () => {
    const e = env({ OWNER_EMAILS: 'Boss@Example.com' });
    assert.equal(isOwnerEmail('boss@example.com', true, e), true);
    assert.equal(isOwnerEmail('boss@example.com', false, e), false);
    assert.equal(isOwnerEmail('other@example.com', true, e), false);
    assert.equal(isOwnerEmail(undefined, true, e), false);
    assert.equal(isOwnerEmail('', true, env({})), false);
  });

  it('hides lab routes and limits customers to portal routes', () => {
    for (const p of ['/api/media/podcast', '/API/Training/export', '/api/training-jobs/x/benchmark', '/api/agents/council-debate', '/api/resources/human-staff/1']) {
      assert.equal(isHiddenApiPath(p, false), true, p);
      assert.equal(isHiddenApiPath(p, true), false, p);
    }
    assert.equal(isHiddenApiPath('/api/media/transcribe', false), false);
    assert.equal(isCustomerApiPath('/api/customer/overview'), true);
    assert.equal(isCustomerApiPath('/api/customers-secret'), false);
    assert.equal(isCustomerApiPath('/api/analytics/nl2sql'), false);
  });

  it('treats placeholder app URLs as missing', () => {
    assert.equal(getPublicAppUrl(env({ APP_URL: 'MY_APP_URL' })), null);
    assert.equal(getPublicAppUrl(env({ APP_URL: 'https://app.example.com/x/' })), 'https://app.example.com');
  });
});
