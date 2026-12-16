import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { transpileModule, ModuleKind, ScriptTarget } from "typescript";
function harness({authenticated=true,allowed=true,cached=false,staff=true}={}) {
 const outbound = vi.fn().mockResolvedValue(Response.json({data:{id:"sv1-1",name:"Fixture card"}}));
 const write = vi.fn().mockResolvedValue({error:null});
 const query:any = { select:()=>query,eq:()=>query,maybeSingle:async()=>({data:cached?{id:"sv1-1",prices_updated_at:new Date().toISOString()}:null}),upsert:write };
 const admin={from:()=>query,rpc:async()=>({data:allowed,error:null})}; const caller={rpc:async(name:string)=>({data:name==='has_role'?staff:true,error:null})};
 const create = vi.fn().mockReturnValueOnce(admin).mockReturnValue(caller);
 const source=readFileSync('supabase/functions/card-prices/index.ts','utf8').replace(/^import .*;\n/gm,'');
 const output=transpileModule(source,{compilerOptions:{module:ModuleKind.None,target:ScriptTarget.ES2022}}).outputText;
 let handler: (request:Request)=>Promise<Response> = async()=>new Response(null,{status:500});
 const deno={env:{get:(k:string)=>k==='SUPABASE_URL'?'https://fixture.invalid':'fixture'},serve:(h:typeof handler)=>{handler=h;}};
 new Function('createClient','verifyUser','Deno','fetch',output)(create,async()=>authenticated?{ok:true,userId:'fixture-user',token:'fixture-token'}:{ok:false},deno,outbound);
 return { call:()=>handler(new Request('https://fixture.invalid/card-prices?id=sv1-1')),outbound,write };
}
describe('card-price provider boundary',()=>{
 it('keeps public cached cards without spending remote quota',async()=>{const h=harness({cached:true,authenticated:false});expect((await h.call()).status).toBe(200);expect(h.outbound).not.toHaveBeenCalled();});
 it('refuses unauthenticated refresh before remote calls or writes',async()=>{const h=harness({authenticated:false});expect((await h.call()).status).toBe(401);expect(h.outbound).not.toHaveBeenCalled();expect(h.write).not.toHaveBeenCalled();});
 it('refuses exhausted quota before remote calls',async()=>{const h=harness({allowed:false});expect((await h.call()).status).toBe(429);expect(h.outbound).not.toHaveBeenCalled();});
 it('retains authenticated bounded refresh and writes only the matching public card',async()=>{const h=harness();expect((await h.call()).status).toBe(200);expect(h.outbound).toHaveBeenCalledTimes(1);expect(h.write).toHaveBeenCalledWith(expect.objectContaining({id:'sv1-1'}),{onConflict:'id'});});
 it('never lets an ordinary member refresh or rewrite the shared catalog',async()=>{const h=harness({staff:false});expect((await h.call()).status).toBe(403);expect(h.outbound).not.toHaveBeenCalled();expect(h.write).not.toHaveBeenCalled();});
});
