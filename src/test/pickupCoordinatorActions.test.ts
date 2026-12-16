import { describe, expect, it, vi } from "vitest";
import { checkIn, postponeAppointment, readyEarly } from "@/lib/pickupCenter.server";
describe("Pickup coordinator protected actions", () => {
  it("postpones only through the participant-checking database function", async () => {
    const rpc=vi.fn().mockResolvedValue({ data: {ok:true}, error:null });
    expect(await postponeAppointment({rpc},"verified-person","existing-order")).toEqual({ok:true});
    expect(rpc).toHaveBeenCalledWith("pickup_postpone_appointment",{_order_id:"existing-order",_user:"verified-person"});
  });
  it("surfaces a paused pickup instead of pretending postponement succeeded", async () => {
    const rpc=vi.fn().mockResolvedValue({data:null,error:{code:"P0001",message:"pickup is paused for review"}});
    expect((await postponeAppointment({rpc},"person","order")).ok).toBe(false);
  });
  it("readiness never calls check-in or settlement", async () => {
    const rpc=vi.fn().mockResolvedValue({data:{ok:true},error:null});
    await readyEarly({rpc},"person","order");
    expect(rpc).toHaveBeenCalledExactlyOnceWith("pickup_ready_early",{_order_id:"order",_user:"person"});
  });
  it("arrival remains blocked when either safety code is missing", async () => {
    const rpc=vi.fn().mockResolvedValue({data:false,error:null});
    const r=await checkIn({rpc},"person","order",{latitude:1,longitude:2,accuracyM:5,readingAt:new Date().toISOString()});
    expect(r.ok).toBe(false); expect(rpc).toHaveBeenCalledTimes(1);
  });
});
