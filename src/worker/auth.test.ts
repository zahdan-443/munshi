import { describe, expect, it } from 'vitest';
import { constantTimeEqual, createSessionToken, verifySessionToken } from './auth';

const SECRET = 'test-secret-that-is-long-enough-123456';

describe('session tokens', () => {
  it('round-trips a valid token', async () => {
    const token = await createSessionToken(SECRET);
    expect(token).toContain('.');
    expect(await verifySessionToken(token, SECRET)).toBe(true);
  });

  it('rejects a token signed with another secret', async () => {
    const token = await createSessionToken(SECRET);
    expect(await verifySessionToken(token, 'another-secret-that-is-long-enough')).toBe(false);
  });

  it('rejects a tampered payload', async () => {
    const token = await createSessionToken(SECRET);
    const [payload, signature] = token.split('.');
    const tampered = `${payload}.x${signature.slice(1)}`;
    expect(await verifySessionToken(tampered, SECRET)).toBe(false);
  });

  it('rejects an expired token', async () => {
    const token = await createSessionToken(SECRET, -1000);
    expect(await verifySessionToken(token, SECRET)).toBe(false);
  });

  it('rejects garbage', async () => {
    expect(await verifySessionToken('', SECRET)).toBe(false);
    expect(await verifySessionToken('nonsense', SECRET)).toBe(false);
    expect(await verifySessionToken('a.b', SECRET)).toBe(false);
  });
});

describe('constantTimeEqual', () => {
  it('matches equal strings and rejects different ones', () => {
    expect(constantTimeEqual('hello', 'hello')).toBe(true);
    expect(constantTimeEqual('hello', 'hellp')).toBe(false);
    expect(constantTimeEqual('hello', 'hello!')).toBe(false);
  });
});
