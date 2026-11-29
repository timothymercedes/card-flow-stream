import { describe,it,expect } from 'vitest';
import { personalCoverMode,approvedCoverChoices } from './personalCover';
describe('personal cover composition',()=>{
  it('shows a designed empty cover without inventing imagery',()=>expect(personalCoverMode([{slot:'avatar'}])).toBe('empty'));
  it('uses the full-bleed treatment for one registered cover',()=>expect(personalCoverMode([{slot:'cover2'}])).toBe('image'));
  it('retains collage for three distinct cover panels',()=>expect(personalCoverMode([{slot:'cover0'},{slot:'cover1'},{slot:'cover2'}])).toBe('collage'));
  it('does not turn duplicate bindings into a collage',()=>expect(personalCoverMode([{slot:'cover0'},{slot:'cover0'}])).toBe('image'));
  it('excludes unreviewed, pending and store imagery from approved choices',()=>expect(approvedCoverChoices([{slot:'cover0',kind:'image'},{slot:'cover1',kind:'image',review_state:'pending'},{slot:'banner',kind:'image',review_state:'approved'}])).toEqual([]));
  it('offers only explicitly approved personal cover images',()=>expect(approvedCoverChoices([{slot:'cover0',kind:'image',review_state:'approved'}])).toEqual([{slot:'cover0',kind:'image',review_state:'approved'}]));
});