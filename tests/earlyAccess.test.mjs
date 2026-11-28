import test from 'node:test';
import assert from 'node:assert/strict';
import { validateEarlyAccess } from '../website/lib/earlyAccessRequest.ts';

test('early access accepts a normalized email and optional fields', () => {
  const result = validateEarlyAccess({
    email: '  Ada@Example.com ',
    company: ' Northwind ',
    useCase: 'Finance team',
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.value, {
    email: 'ada@example.com',
    company: 'Northwind',
    useCase: 'Finance team',
  });
});

test('early access rejects a missing or invalid email without recording', () => {
  assert.equal(validateEarlyAccess({ email: '  ' }).ok, false);
  assert.match(validateEarlyAccess({ email: 'not-an-email' }).message, /Nothing was recorded/);
});

test('early access rejects an unknown use case and an oversized company', () => {
  assert.equal(validateEarlyAccess({ email: 'ada@example.com', useCase: 'Everything' }).ok, false);
  assert.equal(validateEarlyAccess({ email: 'ada@example.com', company: 'x'.repeat(121) }).ok, false);
});

test('early access treats a honeypot fill as unrecorded', () => {
  const result = validateEarlyAccess({ email: 'ada@example.com', honeypot: 'https://spam.example' });
  assert.equal(result.ok, false);
  assert.match(result.message, /Nothing was recorded/);
});
