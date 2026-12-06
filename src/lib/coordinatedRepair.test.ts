import { describe, expect, it, vi } from 'vitest';
import { retryFeedModeration, safeFeedVerdict } from './feedModeration';
import { hashtags, escapedFeedSearch, matchesFeedSearch, uniqueNewest, FEED_PAGE_SIZE } from './communityFeed';
import { staffTimeSummary, csvCell } from './staffMonitoring';
import { publicCompletedSale, type SaleEvidence } from './homeActivity';
import { sanitizeAuthDiagnostic } from './authDiagnostics';

describe('safe image checks', () => {
 it.each(['unknown','error','unparsed'])('never approves the legacy %s fallback', category => expect(safeFeedVerdict({allowed:true,category}).status).toBe('pending'));
 it('retries three times then stays pending', async () => { const call=vi.fn(async()=>{throw new Error('timeout');}); expect((await retryFeedModeration(call,async()=>{})).status).toBe('pending'); expect(call).toHaveBeenCalledTimes(3); });
 it('recovers a temporary failure only with a verified verdict', async () => {const call=vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({allowed:true,category:'card'}); expect((await retryFeedModeration(call,async()=>{})).status).toBe('approved');expect(call).toHaveBeenCalledTimes(2);});
 it('stops at rejection',async()=>{const call=vi.fn(async()=>({allowed:false,reason:'unsafe'})); expect((await retryFeedModeration(call)).status).toBe('rejected');expect(call).toHaveBeenCalledTimes(1);});
});
describe('feed search and realtime pages',()=>{
 it('deduplicates normalized hashtags and accepts international tags',()=>expect(hashtags('#Pokemon #pokemon #Pokémon #123 not#bad')).toEqual(['pokemon','pokémon']));
 it('matches exact hashtags, not similarly prefixed tags',()=>{expect(matchesFeedSearch('#PokemonGo','#pokemon')).toBe(false);expect(matchesFeedSearch('#Pokemon','#pokemon')).toBe(true);});
 it('matches phrases and partial keywords',()=>expect(matchesFeedSearch('Rare collector edition','collect')).toBe(true));
 it('escapes literal wildcard searches',()=>expect(escapedFeedSearch('100%_')).toBe('100\\%\\_'));
 it('deduplicates overlapping realtime pages and keeps newest first',()=>expect(uniqueNewest([{id:'a',created_at:'2026-01-01'},{id:'b',created_at:'2026-01-02'},{id:'a',created_at:'2026-01-01'}]).map(r=>r.id)).toEqual(['b','a']));
 it('uses bounded twenty-post pages',()=>expect(FEED_PAGE_SIZE).toBe(20));
});
const heartbeat=(receivedAt:number,sequence:number,change={})=>({sessionId:'s',tabId:'t',sequence,receivedAt,visible:true,connected:true,interactionAgeMs:0,...change});
describe('staff time estimates',()=>{
 it('login without interaction never counts as work',()=>expect(staffTimeSummary([heartbeat(0,0,{interactionAgeMs:null}),heartbeat(30000,1,{interactionAgeMs:null})],0,60000)).toEqual({activeMs:0,idleMs:30000,sessionMs:60000,unobservedMs:30000}));
 it('deduplicates repeated heartbeats',()=>expect(staffTimeSummary([heartbeat(0,0),heartbeat(30000,1),heartbeat(30000,1)],0,30000).activeMs).toBe(30000));
 it('does not double-count overlapping tabs',()=>expect(staffTimeSummary([heartbeat(0,0),heartbeat(30000,1),heartbeat(0,0,{tabId:'other'}),heartbeat(30000,1,{tabId:'other'})],0,30000).activeMs).toBe(30000));
 it('background tabs are not active',()=>expect(staffTimeSummary([heartbeat(0,0),heartbeat(30000,1,{visible:false})],0,30000).activeMs).toBe(0));
 it('inactivity threshold stops active counting',()=>expect(staffTimeSummary([heartbeat(0,0),heartbeat(30000,1,{interactionAgeMs:300000})],0,30000).activeMs).toBe(0));
 it('disconnected gaps are not active or idle',()=>expect(staffTimeSummary([heartbeat(0,0),heartbeat(90000,1)],0,90000)).toEqual({activeMs:0,idleMs:0,sessionMs:90000,unobservedMs:90000}));
 it('CSV neutralizes spreadsheet formulas',()=>expect(csvCell('=IMPORTDATA("url")')).toBe('"\'=IMPORTDATA(""url"")"'));
});
const sale:SaleEvidence={completed:true,paid:true,refunded:false,cancelled:false,disputed:false,title:'Card',imageUrl:null,finalPrice:25,soldAt:'2026-12-06',division:'marketplace'};
describe('recently sold publication boundary',()=>{
 it.each(['completed','paid'] as const)('requires %s',key=>expect(publicCompletedSale({...sale,[key]:false})).toBeNull());
 it.each(['refunded','cancelled','disputed'] as const)('excludes %s',key=>expect(publicCompletedSale({...sale,[key]:true})).toBeNull());
 it('never returns buyer fields and never permits purchase',()=>{const output=publicCompletedSale({...sale,buyerEmail:'secret'} as SaleEvidence);expect(output).not.toHaveProperty('buyerEmail');expect(output?.purchasable).toBe(false);});
});
it('redacts OAuth state and URL credentials from diagnostics',()=>expect(sanitizeAuthDiagnostic({state:'private',url:'https://app.test/callback?code=private#access_token=private'})).toEqual({state:'[redacted:7]',url:'https://app.test/callback'}));
