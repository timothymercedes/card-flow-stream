import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn() } }));

import { databaseStepMessage, isMissingDatabaseStep } from "./databaseStep";

describe("database steps awaiting approval", () => {
  it("treats only a missing function as 'not installed'", () => {
    expect(isMissingDatabaseStep({ code: "PGRST202" })).toBe(true);
    expect(isMissingDatabaseStep({ code: "42883" })).toBe(true);
    expect(isMissingDatabaseStep({ code: "42501", message: "Only the host can spin right now" })).toBe(false);
    expect(isMissingDatabaseStep({ code: "P0001", message: "The wheel is locked while it is spinning" })).toBe(false);
    expect(isMissingDatabaseStep(null)).toBe(false);
  });

  it("shows the database's refusal in its own words and hides internal errors", () => {
    expect(databaseStepMessage({ message: "Only the Owner or an Admin the Owner has authorised can decide a giveaway redraw" }, "x"))
      .toBe("Only the Owner or an Admin the Owner has authorised can decide a giveaway redraw");
    expect(databaseStepMessage({ message: "permission denied for table giveaway_prize_orders" }, "Not available")).toBe("Not available");
    expect(databaseStepMessage(null, "Not available")).toBe("Not available");
  });
});
