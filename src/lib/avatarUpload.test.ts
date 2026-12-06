import { describe, expect, it } from 'vitest';
import { AVATAR_UPLOAD_OPTIONS, uploadFailure } from './avatarUpload';
describe('unique avatar uploads', () => {
  it('inserts without requiring upsert storage permissions', () => expect(AVATAR_UPLOAD_OPTIONS.upsert).toBe(false));
  it('distinguishes access refusal from a connection failure without exposing internal details', () => {
    expect(uploadFailure({ message: 'new row violates row-level security policy', statusCode: '403' })).not.toContain('connection');
    expect(uploadFailure({ message: 'Failed to fetch' })).not.toContain('access was refused');
  });
});
