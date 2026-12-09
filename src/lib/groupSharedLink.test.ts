import { describe, expect, it } from 'vitest';
import { groupSharedListing } from './groupSharedLink';
const id = 'fa846ce7-b3d1-4e50-a216-f6369dd38e4a';
describe('group share pointers', () => {
  it('opens canonical and current-preview listing links', () => {
    expect(groupSharedListing(`Shared\nhttps://pullbidlive.com/market/${id}`, null)).toBe(id);
    expect(groupSharedListing(`Shared\nhttp://localhost:8080/market/${id}`, 'localhost:8080')).toBe(id);
  });
  it('never reads an internal listing for an external or lookalike host', () => {
    expect(groupSharedListing(`https://pullbidlive.com.evil.test/market/${id}`, null)).toBeNull();
    expect(groupSharedListing(`https://outside.test/market/${id}`, null)).toBeNull();
  });
  it('refuses malformed ids and unrelated destinations', () => {
    expect(groupSharedListing('https://pullbidlive.com/market/private', null)).toBeNull();
    expect(groupSharedListing(`https://pullbidlive.com/orders/${id}`, null)).toBeNull();
  });
});
