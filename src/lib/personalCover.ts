export const PERSONAL_COVER_SLOTS = ['cover0','cover1','cover2'] as const;
export function personalCoverMode(media: {slot:string}[]): 'empty'|'image'|'collage' {
  const slots = new Set(media.filter(m=>PERSONAL_COVER_SLOTS.some(s=>s===m.slot)).map(m=>m.slot));
  return slots.size === 0 ? 'empty' : slots.size === 1 ? 'image' : 'collage';
}
export function approvedCoverChoices<T extends {slot:string;kind?:string;review_state?:string}>(media:T[]):T[] {
  return media.filter(m=>m.kind==='image' && m.review_state==='approved' && PERSONAL_COVER_SLOTS.some(s=>s===m.slot));
}