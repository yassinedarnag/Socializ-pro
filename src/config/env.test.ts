import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  getEnvSecret,
  getModalityCapabilityList,
  getSafeConfigDiagnostics,
  isValidEnvVarName,
  loadServerConfig,
  parsePositiveInt,
} from './env.ts';

describe('config/env', () => {
  it('validates uppercase environment variable identifiers strictly', () => {
    assert.equal(isValidEnvVarName('GEMINI_API_KEY'), true);
    assert.equal(isValidEnvVarName('OLLAMA_BASE_URL'), true);
    assert.equal(isValidEnvVarName('bad_lowercase'), false);
    assert.equal(isValidEnvVarName('1STARTS_WITH_NUM'), false);
    assert.equal(isValidEnvVarName('HAS-DASH'), false);
    assert.equal(isValidEnvVarName(''), false);
  });

  it('returns empty string for invalid env names without reading process.env', () => {
    const fakeEnv = { SECRET_KEY: 'topsecret' } as NodeJS.ProcessEnv;
    assert.equal(getEnvSecret('SECRET_KEY', fakeEnv), 'topsecret');
    assert.equal(getEnvSecret('secret_key', fakeEnv), '');
    assert.equal(getEnvSecret('../passwd', fakeEnv), '');
  });

  it('clamps and parses positive integers with fallback', () => {
    assert.equal(parsePositiveInt(undefined, 3000, 1, 65535), 3000);
    assert.equal(parsePositiveInt('abc', 3000, 1, 65535), 3000);
    assert.equal(parsePositiveInt('0', 3000, 1, 65535), 3000);
    assert.equal(parsePositiveInt('8080', 3000, 1, 65535), 8080);
    assert.equal(parsePositiveInt('999999', 3000, 1, 65535), 65535);
  });

  it('loads server config and secret-free diagnostics accurately', () => {
    const mockEnv: NodeJS.ProcessEnv = {
      NODE_ENV: 'production',
      PORT: '4000',
      LOG_LEVEL: 'warn',
      OLLAMA_BASE_URL: 'http://ollama.local:11434',
      WEBHOOK_SIGNING_SECRET: 'super-secret-value-never-expose',
      SQL_HOST: '10.0.0.1',
      SQL_USER: 'app',
      SQL_DB_NAME: 'bos',
      SQL_PASSWORD: 'db-password',
    };

    const cfg = loadServerConfig(mockEnv);
    assert.equal(cfg.port, 4000);
    assert.equal(cfg.isProduction, true);
    assert.equal(cfg.logLevel, 'warn');
    assert.equal(cfg.capabilities.ollama, true);
    assert.equal(cfg.capabilities.webhook_signing, true);
    assert.equal(cfg.capabilities.gemini, false);

    const diag = getSafeConfigDiagnostics(mockEnv);
    const serialized = JSON.stringify(diag);
    assert.equal(diag.databaseConfigured, true);
    assert.equal(diag.summary.configuredCount, 2);
    assert.equal(diag.summary.openSourceConfiguredCount, 2);
    assert.equal(serialized.includes('super-secret-value-never-expose'), false);
    assert.equal(serialized.includes('db-password'), false);
    assert.equal(getModalityCapabilityList(mockEnv).length, 12);
  });
});
