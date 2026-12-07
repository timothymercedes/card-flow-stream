import { expect, it } from 'vitest';
import { createReelDraftSession } from './reelDraftSession';
it('keeps drafts for the same viewer only and discards them on sign-out or account change', () => {
  const session = createReelDraftSession<{ caption: string }>();
  session.save('alice', { caption: 'Private draft' });
  expect(session.read('alice')).toEqual({ caption: 'Private draft' });
  expect(session.read('bob')).toBeNull();
  expect(session.read('alice')).toBeNull();
  session.save('alice', { caption: 'New draft' });
  expect(session.read(null)).toBeNull();
  expect(session.read('alice')).toBeNull();
});
it('completion for a previous viewer cannot clear the current viewer draft', () => {
  const session = createReelDraftSession<string>();
  session.save('bob', 'Current draft');
  session.clear('alice');
  expect(session.read('bob')).toBe('Current draft');
});
