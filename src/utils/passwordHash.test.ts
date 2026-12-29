import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createOpaqueSessionToken,
  hashPassword,
  hashSessionToken,
  isLocalSessionToken,
  isValidEmailFormat,
  isValidUsernameFormat,
  normalizeIdentifier,
  verifyPassword,
} from './passwordHash.ts';

test('hashPassword and verifyPassword use salted scrypt and constant-time checks', () => {
  const hashA = hashPassword('Str0ng!Pass#1');
  const hashB = hashPassword('Str0ng!Pass#1');
  assert.notEqual(hashA, hashB, 'salted hashes should differ');
  assert.equal(verifyPassword('Str0ng!Pass#1', hashA), true);
  assert.equal(verifyPassword('WrongPass!1', hashA), false);
  assert.equal(verifyPassword('', hashA), false);
  assert.equal(verifyPassword('Str0ng!Pass#1', 'plaintext-invalid'), false);
});

test('opaque local session tokens hash deterministically and validate prefix', () => {
  const token = createOpaqueSessionToken();
  assert.equal(isLocalSessionToken(token), true);
  assert.equal(isLocalSessionToken('firebase-jwt-token'), false);
  assert.equal(hashSessionToken(token).length, 64);
  assert.notEqual(hashSessionToken(token), token);
});

test('identifier, email, and username validation behave accurately', () => {
  assert.equal(normalizeIdentifier('  Owner@Example.COM '), 'owner@example.com');
  assert.equal(isValidEmailFormat('owner@example.com'), true);
  assert.equal(isValidEmailFormat('not-an-email'), false);
  assert.equal(isValidUsernameFormat('owner_1'), true);
  assert.equal(isValidUsernameFormat('ab'), false);
  assert.equal(isValidUsernameFormat('bad space'), false);
});
