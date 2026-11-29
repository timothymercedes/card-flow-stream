import { describe, expect, it } from 'vitest';
import { validateImageEnvelope, validateImageDimensions, PROFILE_IMAGE_MAX_BYTES } from './profileImageValidation';

describe('profile image validation', () => {
  const jpg = new Uint8Array([255,216,255,224,0,0,0,0,0,0,0,0]);
  it('accepts a matching JPEG header within the 5 MB envelope', () => expect(() => validateImageEnvelope('image/jpeg',PROFILE_IMAGE_MAX_BYTES,jpg)).not.toThrow());
  it('rejects a renamed executable even with a JPEG MIME', () => expect(() => validateImageEnvelope('image/jpeg',1024,new Uint8Array(12))).toThrow('content'));
  it('rejects MIME mismatch', () => expect(() => validateImageEnvelope('image/png',1024,jpg)).toThrow('content'));
  it('rejects files above 5 MB', () => expect(() => validateImageEnvelope('image/jpeg',PROFILE_IMAGE_MAX_BYTES+1,jpg)).toThrow('5 MB'));
  it('rejects unsupported SVG', () => expect(() => validateImageEnvelope('image/svg+xml',100,jpg)).toThrow());
  it('rejects dimensions below 128 pixels', () => expect(() => validateImageDimensions(127,128)).toThrow());
  it('rejects more than 32 megapixels', () => expect(() => validateImageDimensions(8000,8000)).toThrow());
  it('accepts supported dimensions', () => expect(() => validateImageDimensions(1600,900)).not.toThrow());
});