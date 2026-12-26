import { afterEach, describe, expect, it, vi } from 'vitest';
import { validateEasyPostAddress } from '@/lib/easypost.server';
import { easyPostTrackReader } from '@/lib/trackingRecovery.server';
const env = { EASYPOST_API_KEY: 'EZAKfixture', EASYPOST_LIVE_RELEASED: 'true', SUPABASE_URL:'https://yklpitgmqyclscnsswte.supabase.co' };
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
describe('exclusive EasyPost verification and recovery', () => {
  it('converts carrier delivery verification into the existing address advice without changing addresses', async () => {
    vi.stubEnv('EASYPOST_TEST_API_KEY','EZTKfixture');
    const fetcher = vi.fn(async (_url: unknown) => Response.json({street1:'123 MAIN',city:'BUFFALO',state:'NY',zip:'14201',verifications:{delivery:{success:true}}}));
    vi.stubGlobal('fetch',fetcher);
    expect(await validateEasyPostAddress({name:'Seller',street1:'123 Main',city:'Buffalo',state:'NY',zip:'14201',country:'US'})).toMatchObject({validation_results:{is_valid:true}});
    expect(String(fetcher.mock.calls[0]?.[0])).toContain('easypost.com');
  });
  it('reads only a saved purchased shipment and its automatic tracker, never creates a paid tracker', async () => {
    const fetcher = vi.fn(async (url: unknown) => Response.json(String(url).includes('/shipments/') ? {id:'shp_own',mode:'production',tracking_code:'9400000000000001',tracker:{id:'trk_own'}} : {mode:'production',tracking_code:'9400000000000001',tracking_details:[{status:'delivered',datetime:'2026-12-26T10:00:00Z',message:'Delivered'}]}));
    vi.stubGlobal('fetch',fetcher);
    expect(await easyPostTrackReader(env)('usps','9400000000000001','shp_own')).toMatchObject({test:false,tracking_history:[{status:'DELIVERED'}]});
    expect(fetcher.mock.calls).toHaveLength(2);
    expect(await easyPostTrackReader(env)('usps','9400000000000001','old_shippo_transaction')).toBeNull();
    expect(fetcher.mock.calls).toHaveLength(2);
  });
  it('refuses another tracking number or simulated provider record', async () => {
    vi.stubGlobal('fetch',vi.fn(async()=>Response.json({id:'shp_own',mode:'test',tracking_code:'another',tracker:{id:'trk_own'}})));
    expect(await easyPostTrackReader(env)('usps','9400000000000001','shp_own')).toBeNull();
  });
});
