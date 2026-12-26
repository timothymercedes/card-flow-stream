import { describe,it,expect } from 'vitest';
import { managementPage, readManagementRows, csvCell } from './managementLists';
import { liveWinPayable, unpaidWinDeadline, unpaidWinState } from './unpaidWin';
import { performanceMetrics } from './sellerManagement';
import { claimLiveWinPayment } from './liveWinPayment.server';
describe('coordinated seller and order rules', () => {
  it('fills complete inventory despite a lower Data API cap', async () => {
    const all = Array.from({length:501},(_,id) => ({id}));
    const r = await readManagementRows(async from => ({data:all.slice(from,from+73),error:null,count:501}));
    expect(r.data).toEqual(all); expect(managementPage(r.data!,26).rows).toEqual([{id:500}]);
  });
  it('reports failed list reads instead of a partial export', async () => {
    expect(await readManagementRows(async () => ({data:null,error:'unreachable'}))).toEqual({data:null,error:'unreachable'});
  });
  it('exports spreadsheet formulas as text', () => { expect(csvCell('=IMPORTDATA("url")')).toBe('"\'=IMPORTDATA(""url"")"'); });
  it('expires at the exact official end, with no grace', () => {
    const end='2026-12-25T20:00:00Z';expect(unpaidWinDeadline(end)).toBe('2026-12-25T20:00:00.000Z');expect(unpaidWinState(end,Date.parse(end))).toBe('expired');
  });
  it('a paused show without an official end can retry; ended and unknown cannot', () => {
    expect(liveWinPayable({status:'paused',ended_at:null})).toBe(true);expect(liveWinPayable({status:'live',ended_at:null})).toBe(true);expect(liveWinPayable({status:'ended',ended_at:null})).toBe(false);expect(liveWinPayable(null)).toBe(false);
  });
  it('new charges fail closed without an installed or reachable guard', async () => {
    expect(await claimLiveWinPayment({rpc:async()=>({data:true,error:'unavailable'})} as never,'order','buyer')).toBe(false);
    expect(await claimLiveWinPayment({rpc:async()=>{throw Error('offline')}} as never,'order','buyer')).toBe(false);
    expect(await claimLiveWinPayment({rpc:async()=>({data:true,error:null})} as never,'order','buyer')).toBe(true);
  });
  it('missing v2 alone preserves deployed in-show charging; a closed show never falls back', async () => {
    const make=(ended: boolean) => ({rpc:async(name:string)=> name.endsWith('_v2') ? {data:null,error:{code:'PGRST202'}} : {data:true,error:null},from:(table:string)=>{const q:any={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:table==='orders'?{stream_id:'show',buyer_id:'buyer',payment_status:'failed',status:'pending'}:{status:ended?'ended':'live',ended_at:ended?'2026-12-25T20:00:00Z':null},error:null})};return q;}});
    expect(await claimLiveWinPayment(make(false) as never,'order','buyer')).toBe(true);
    expect(await claimLiveWinPayment(make(true) as never,'order','buyer')).toBe(false);
  });
  it('unpaid cancelled wins never reduce seller performance', () => {
    const m=performanceMetrics([{status:'cancelled',payment_status:'cancelled'},{status:'delivered',payment_status:'paid'}],[]);expect(m.completion).toBe(100);expect(m.cancellation).toBe(0);expect(m.rating).toBeNull();expect(m.onTime).toBeNull();
  });
});

import { readCountedPage } from './managementLists';
describe('complete numbered management pages', () => {
  it('fills the requested page under a lower service cap without including records from other pages', async () => {
    const all = Array.from({length: 401}, (_,id) => ({id}));
    const r = await readCountedPage(async (from,to) => ({data:all.slice(from,Math.min(to+1,from+37)),count:all.length,error:null}),150,150);
    expect(r.total).toBe(401); expect(r.rows).toEqual(all.slice(150,300));
  });
  it('refuses partial records and unknown totals on failed reads', async () => {
    await expect(readCountedPage(async () => ({data:[],count:null,error:null}),0,150)).rejects.toThrow('count');
    await expect(readCountedPage(async () => ({data:[],count:1,error:'offline'}),0,150)).rejects.toThrow('read');
  });
});
