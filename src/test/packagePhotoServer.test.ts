import {beforeEach,describe,expect,it,vi} from 'vitest';
import jpeg from 'jpeg-js';
const h=vi.hoisted(()=>({seller:'b0000000-0000-4000-8000-000000000001',row:{} as any,rpc:vi.fn(),uploads:new Map<string,Uint8Array>(),removed:[] as string[],failUpload:false,viewer:'buyer'}));
vi.mock('@/integrations/supabase/client.server',()=>({supabaseAdmin:{
 from:()=>{const q:any={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:h.row,error:null})};return q;},
 rpc:(...args:any[])=>h.rpc(...args),
 storage:{from:()=>({upload:async(path:string,bytes:Uint8Array)=>{h.uploads.set(path,bytes);return {error:h.failUpload?{message:'storage failed'}:null};},download:async(path:string)=>({data:new Blob([new Uint8Array(h.uploads.get(path)!).buffer]),error:null}),remove:async(paths:string[])=>{h.removed.push(...paths);return {error:null};}})}
}}));
vi.mock('@/lib/saleEvidence.server',()=>({evidenceViewer:async()=>h.viewer,sha256Hex:async(bytes:Uint8Array)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new Uint8Array(bytes).buffer))).map(x=>x.toString(16).padStart(2,'0')).join('')}));
import {attachPackagePhoto,releaseSmartScanMedia} from '@/lib/smartScan.server';
const caller={rpc:async()=>({data:true,error:null})};
function input(){const original=jpeg.encode({data:new Uint8Array(360*360*4).fill(220),width:360,height:360},90).data;const stamped=jpeg.encode({data:new Uint8Array(360*440*4).fill(180),width:360,height:440},90).data;return {evidenceId:'a0000000-0000-4000-8000-000000000001',original:'data:image/jpeg;base64,'+Buffer.from(original).toString('base64'),stamped:'data:image/jpeg;base64,'+Buffer.from(stamped).toString('base64'),regions:[{x:0.2,y:0.2,width:0.4,height:0.4}],privacyConfirmed:true as const};}
beforeEach(()=>{h.row={id:'a0000000-0000-4000-8000-000000000001',seller_id:h.seller,status:'verified',package_photo:null};h.rpc.mockReset();h.uploads.clear();h.removed=[];h.failUpload=false;});
describe('private package photo save',()=>{
 it('refuses another seller before any uploads',async()=>{await expect(attachPackagePhoto(caller,'other',input())).rejects.toThrow('seller');expect(h.uploads.size).toBe(0);expect(h.rpc).not.toHaveBeenCalled();});
 it('retains winner files and does not upload on a repeat',async()=>{h.row.package_photo={originalPath:'winner',buyerPath:'winner-buyer'};await expect(attachPackagePhoto(caller,h.seller,input())).resolves.toEqual({ok:true,already:true});expect(h.uploads.size).toBe(0);});
 it('server masks label pixels while retaining clear package pixels',async()=>{h.rpc.mockImplementation(async(_name:string,args:any)=>{h.row.package_photo=args._photo;return {data:true,error:null};});await attachPackagePhoto(caller,h.seller,input());const bytes=h.uploads.get(h.row.package_photo.buyerPath)!;const decoded=jpeg.decode(bytes,{useTArray:true});expect(decoded.data[(150*360+150)*4]).toBeLessThan(20);expect(decoded.data[(10*360+10)*4]).toBeGreaterThan(210);expect(h.removed).toEqual([]);});
 it('cleans only losing-request staging files, not the concurrent winner',async()=>{h.rpc.mockImplementation(async()=>{h.row.package_photo={originalPath:'winner-original',buyerPath:'winner-buyer'};return {data:false,error:null};});await attachPackagePhoto(caller,h.seller,input());expect(h.removed.length).toBe(2);expect(h.removed).not.toContain('winner-original');expect(h.removed).not.toContain('winner-buyer');});
 it('cleans staging after a definite database refusal',async()=>{h.rpc.mockResolvedValue({error:{code:'P0001',message:'already_in_carrier_custody_or_closed'}});await expect(attachPackagePhoto(caller,h.seller,input())).rejects.toThrow('not attached');expect(h.removed.length).toBe(2);});
 it('never erases evidence on an uncertain network result',async()=>{h.rpc.mockResolvedValue({error:{message:'Failed to fetch'}});await expect(attachPackagePhoto(caller,h.seller,input())).rejects.toThrow('not attached');expect(h.removed).toEqual([]);});
 it('buyers receive the protected package copy and never the label original',async()=>{
  h.row.buyer_id='buyer';h.row.original_path='private-label';h.row.derivative_path='legacy-mosaic';h.row.package_photo={buyerPath:'masked-package',originalPath:'private-package-original'};
  h.uploads.set('masked-package',new Uint8Array([10,20,30]));h.uploads.set('private-label',new Uint8Array([99]));
  const file=await releaseSmartScanMedia(new Request('http://localhost/api/photo'),'a0000000-0000-4000-8000-000000000001','derivative');
  expect(Array.from(new Uint8Array(await file!.arrayBuffer()))).toEqual([10,20,30]);
  expect(await releaseSmartScanMedia(new Request('http://localhost/api/photo'),'a0000000-0000-4000-8000-000000000001','original')).toBeNull();
 });
 it('cleans a failed staging upload' ,async()=>{h.failUpload=true;await expect(attachPackagePhoto(caller,h.seller,input())).rejects.toThrow('storage_failed');expect(h.removed.length).toBe(1);expect(h.rpc).not.toHaveBeenCalled();});
});
