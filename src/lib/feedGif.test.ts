import { describe, expect, it } from 'vitest';
import { feedGifContent, readFeedGif, feedGifRatingAllowed } from './feedGif';
describe('Community GIF posts', () => {
  it('keeps the caption alongside the chosen GIPHY id', () => {
    expect(readFeedGif(feedGifContent('New collection!', 'abc123XYZ'))).toEqual({ text: 'New collection!', gifId: 'abc123XYZ' });
  });
  it('leaves arbitrary external links as ordinary text', () => {
    expect(readFeedGif('https://other.example/image.gif')).toEqual({ text: 'https://other.example/image.gif', gifId: null });
  });
  it('accepts only G, PG and PG-13 ratings', () => {
    expect(['g', 'pg', 'pg-13', 'r', ''].filter(feedGifRatingAllowed)).toEqual(['g', 'pg', 'pg-13']);
  });
});