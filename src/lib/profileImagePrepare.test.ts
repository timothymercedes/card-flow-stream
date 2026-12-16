import { describe, it, expect } from 'vitest';
import { profileSourceProblem, profileSourceNeedsShrink } from './profileImagePrepare';
import { identityProblem } from './personalProfileCandidate';

describe('profile picture sources', () => {
  it('accepts a phone camera photo above 5 MB instead of refusing it', () => expect(profileSourceProblem('image/jpeg', 9 * 1024 * 1024)).toBeNull());
  it('shrinks a photo above 5 MB or above the kept size', () => {
    expect(profileSourceNeedsShrink(9 * 1024 * 1024, 2000, 1500)).toBe(true);
    expect(profileSourceNeedsShrink(3 * 1024 * 1024, 8064, 6048)).toBe(true);
  });
  it('leaves an ordinary picture untouched', () => expect(profileSourceNeedsShrink(800_000, 1200, 1200)).toBe(false));
  it('refuses files that are not pictures and files above 40 MB with a reason', () => {
    expect(profileSourceProblem('application/pdf', 1000)).toMatch(/JPG, PNG or WebP/);
    expect(profileSourceProblem('image/png', 41 * 1024 * 1024)).toMatch(/40 MB/);
  });
});
describe('profile details the form refuses', () => {
  it('names an empty display name', () => expect(identityProblem({ username: 'sampleuser', display_name: '  ', bio: '' })).toMatch(/display name/i));
  it('names a username with capitals or spaces', () => {
    expect(identityProblem({ username: 'Sample User', display_name: 'Meek', bio: '' })).toMatch(/username/i);
    expect(identityProblem({ username: 'ab', display_name: 'Meek', bio: '' })).toMatch(/username/i);
  });
  it('has nothing to say about valid details', () => expect(identityProblem({ username: 'sampleuser', display_name: 'Sample User', bio: 'hello' })).toBeNull());
});
