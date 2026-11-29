export type ShareOutcome='shared'|'copied'|'cancelled';
/** Presentation gate based on the existing server-maintained public approval projection. */
export function isApprovedPublicStore(profile:unknown):boolean {
  if (!profile || typeof profile !== 'object') return false;
  const row = profile as Record<string,unknown>;
  return typeof row['id']==='string' && typeof row['username']==='string' && !!row['username'] && row['is_seller']===true && row['seller_status']==='approved';
}
export async function shareStoreLink(api: {share?: (data:ShareData)=>Promise<void>;copy:(text:string)=>Promise<void>}, title:string,url:string):Promise<ShareOutcome>{
  if(api.share){try{await api.share({title,url});return 'shared';}catch(error){if(error instanceof Error&&error.name==='AbortError')return 'cancelled';}}
  await api.copy(url);return 'copied';
}
/** Only navigate to a verified current public profile, never a chained alias. */
export function verifiedStoreAlias(requested:string,resolved:unknown,profile:unknown):string|null{
  if(typeof resolved!=='string'||resolved===requested||!resolved||!Array.isArray(profile))return null;
  const row=profile[0] as {username?:unknown;id?:unknown}|undefined;
  return row?.username===resolved&&isApprovedPublicStore(row)?resolved:null;
}