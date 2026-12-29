import assert from 'node:assert/strict';
import test from 'node:test';
import {
  normalizeImportRows,
  parseCsv,
  validateWorkspaceBackupPayload,
} from './importExport.ts';

test('parseCsv handles quoted commas, escaped quotes, and CRLF newlines', () => {
  const csv = '\uFEFFname,notes,monthlyValueUsd\r\n"Acme, Inc.","Said ""hello""\r\nworld","$4,500"\r\nBeta,Simple,1200';
  const parsed = parseCsv(csv);
  assert.deepEqual(parsed.headers, ['name', 'notes', 'monthlyValueUsd']);
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[0].name, 'Acme, Inc.');
  assert.equal(parsed.rows[0].notes, 'Said "hello"\r\nworld');
  assert.equal(parsed.rows[0].monthlyValueUsd, '$4,500');
});

test('normalizeImportRows parses currency strings and flags missing required fields', () => {
  const res = normalizeImportRows('clients', [
    { name: 'Horizon Media', monthlyValueUsd: '$3,800', tier: 'Growth' },
    { industry: 'Tech' },
    { name: 'Bad Num', monthlyValueUsd: 'abc' },
  ]);
  assert.equal(res.validRows.length, 1);
  assert.equal(res.validRows[0].monthlyValueUsd, 3800);
  assert.equal(res.errors.length, 2);
});

test('normalizeImportRows enforces double-entry journal rules and valid account codes', () => {
  const validCodes = new Set(['1000', '4000', '5200']);
  const res = normalizeImportRows(
    'journal_entries',
    [
      { entryDate: '2026-12-28', reference: 'JE-1', description: 'Sale', debitAccountCode: '1000', creditAccountCode: '4000', amountUsd: '500' },
      { entryDate: '2026-12-28', reference: 'JE-2', description: 'Same', debitAccountCode: '1000', creditAccountCode: '1000', amountUsd: '100' },
      { entryDate: '2026-12-28', reference: 'JE-3', description: 'Unknown', debitAccountCode: '9999', creditAccountCode: '4000', amountUsd: '100' },
      { entryDate: '2026-12-28', reference: 'JE-4', description: 'Negative', debitAccountCode: '1000', creditAccountCode: '4000', amountUsd: '-10' },
    ],
    validCodes,
  );
  assert.equal(res.validRows.length, 1);
  assert.equal(res.errors.length, 3);
});

test('validateWorkspaceBackupPayload accepts valid backups and rejects empty/non-object input', () => {
  assert.equal(validateWorkspaceBackupPayload(null).ok, false);
  assert.equal(validateWorkspaceBackupPayload({ foo: 'bar' }).ok, false);
  const ok = validateWorkspaceBackupPayload({ clients: [{ name: 'Acme' }], tasks: [{ title: 'Ship' }] });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.sections.clients.length, 1);
    assert.equal(ok.sections.tasks.length, 1);
  }
});
