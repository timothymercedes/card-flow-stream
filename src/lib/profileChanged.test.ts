import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/sellerIdentity", () => ({ forgetSellerIdentities: () => {} }));

describe("profile change signal", () => {
  it("never sends another tab's announcement back, even after the listener is wired again", async () => {
    const posted: string[] = [];
    let instance: { onmessage: (() => void) | null } | null = null;
    vi.stubGlobal("window", new EventTarget());
    vi.stubGlobal("BroadcastChannel", class { onmessage: (() => void) | null = null; constructor() { instance = this; } postMessage(m: string) { posted.push(m); } });
    const { wireProfileChanged, announceProfileChanged } = await import("./profileChanged");
    const heard = vi.fn();
    wireProfileChanged(heard)();            // wired once and removed (a development remount)
    wireProfileChanged(heard);              // wired again
    announceProfileChanged();
    expect(posted).toEqual(["changed"]);    // this tab's own change is relayed once
    instance!.onmessage!();                 // another tab's change arrives
    expect(heard).toHaveBeenCalledTimes(2);
    expect(posted).toEqual(["changed"]);    // and is not echoed back
  });
});
