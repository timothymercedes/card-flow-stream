import assert from 'node:assert/strict';
import { confirmedPrivateRecording, liveInputRecording, PRIVATE_FLEX_ALLOWED_ORIGINS, PRIVATE_FLEX_SIGNING_SETUP_ERROR } from './privacy.ts';

Deno.test('private input requires signing and exact approved origins', () => {
  assert.throws(() => liveInputRecording(true, false), { message: PRIVATE_FLEX_SIGNING_SETUP_ERROR });
  const recording = liveInputRecording(true, true);
  assert.equal(recording.mode, 'automatic');
  assert.equal(recording.requireSignedURLs, true);
  assert.deepEqual(recording.allowedOrigins, [...PRIVATE_FLEX_ALLOWED_ORIGINS]);
  assert(recording.allowedOrigins?.includes('https://pullbidlive.com'));
  assert(recording.allowedOrigins?.includes('https://id-preview--c81c8301-d89c-4830-8ab7-06f678968bc1.lovable.app'));
  assert(!recording.allowedOrigins?.some(origin => origin.includes('*')));
});

Deno.test('provider success must confirm signed playback and every exact origin', () => {
  assert(confirmedPrivateRecording({ recording: { requireSignedURLs: true, allowedOrigins: [...PRIVATE_FLEX_ALLOWED_ORIGINS] } }));
  for (const result of [
    {},
    { recording: { requireSignedURLs: false, allowedOrigins: [...PRIVATE_FLEX_ALLOWED_ORIGINS] } },
    { recording: { requireSignedURLs: true } },
    { recording: { requireSignedURLs: true, allowedOrigins: ['https://pullbidlive.com'] } },
    { recording: { requireSignedURLs: true, allowedOrigins: [...PRIVATE_FLEX_ALLOWED_ORIGINS, 'https://evil.example'] } },
  ]) assert(!confirmedPrivateRecording(result));
});

Deno.test('public auction and public Flex inputs retain public playback without origin restrictions', () => {
  assert.deepEqual(liveInputRecording(false, false), { mode: 'automatic', requireSignedURLs: false });
  assert.deepEqual(liveInputRecording(false, true), { mode: 'automatic', requireSignedURLs: false });
});
