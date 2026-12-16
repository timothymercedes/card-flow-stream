import { PB_HUB_CLOSED_MESSAGE } from './pbHubLaunch';
/** Check before any provider call, even for orders created before the launch gate. */
export async function assertPbHubOrdersOpen(db: any, orders: Array<{ listing_id?: string | null; company_retail?: boolean | null }>) {
  const ids = orders.flatMap(o => o.listing_id ? [o.listing_id] : []);
  const listings = ids.length ? await db.from('listings').select('id,channel').in('id', ids) : { data: [], error: null };
  if (listings.error || (ids.length > 0 && listings.data?.length !== new Set(ids).size)) throw new Error('Checkout availability could not be verified.');
  if (!orders.some(o => o.company_retail === true) && !listings.data?.some((l: { channel: string | null }) => l.channel === 'pb_store')) return;
  const open = await db.rpc('pb_hub_public_open');
  if (open.error || open.data !== true) throw new Error(PB_HUB_CLOSED_MESSAGE);
}
