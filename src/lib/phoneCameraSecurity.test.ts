import { describe, expect, it } from 'vitest';
import { createPhoneCameraToken, isPhoneCameraToken, phoneAuthorizationExpiry, phoneCameraTokenHash, phoneConnectionNeedsCleanup, PHONE_DISCONNECT_GRACE_MS, PHONE_REVALIDATE_MS, PHONE_SESSION_TTL_MS } from './phoneCameraSecurity';

describe('phone camera bearer security and bounded lifecycle', () => {
  it('creates distinct 128-bit URL tokens and stores only their SHA-256 representation', async () => {
    const first = createPhoneCameraToken();
    const second = createPhoneCameraToken();
    expect(first).toMatch(/^[0-9a-f]{32}$/);
    expect(first).not.toBe(second);
    const hash = await phoneCameraTokenHash(first);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain(first);
    expect(isPhoneCameraToken(hash)).toBe(false);
  });

  it('hashes a known token without exposing it to the RPC payload', async () => {
    await expect(phoneCameraTokenHash('00000000000000000000000000000000')).resolves.toBe('84e0c0eafaa95a34c293f278ac52e45ce537bab5e752a00e6959a13ae103b65a');
  });

  it('requires a current explicit authorization and bounded timers', () => {
    expect(phoneAuthorizationExpiry({ allowed: true, expires_at: new Date(Date.now() + 60_000).toISOString() })).toBeTruthy();
    expect(phoneAuthorizationExpiry({ allowed: false, expires_at: new Date(Date.now() + 60_000).toISOString() })).toBeNull();
    expect(phoneAuthorizationExpiry({ allowed: true, expires_at: '2020-01-01T00:00:00Z' })).toBeNull();
    expect(PHONE_SESSION_TTL_MS).toBe(600_000);
    expect(PHONE_REVALIDATE_MS).toBe(30_000);
    expect(PHONE_DISCONNECT_GRACE_MS).toBe(8_000);
  });

  it('does not leave disconnected or failed peers falsely live', () => {
    expect(phoneConnectionNeedsCleanup('connected')).toBe(false);
    expect(phoneConnectionNeedsCleanup('disconnected')).toBe(true);
    expect(phoneConnectionNeedsCleanup('failed')).toBe(true);
    expect(phoneConnectionNeedsCleanup('closed')).toBe(true);
  });
});
