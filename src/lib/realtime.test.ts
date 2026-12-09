import { describe, expect, it } from "vitest";
import { splitBindingsByTable } from "./realtime";

describe("live updates: one channel per table", () => {
  it("gives each table its own channel so one table without live updates cannot silence the others", () => {
    expect(splitBindingsByTable([
      { type: "postgres_changes", table: "direct_messages" },
      { type: "postgres_changes", table: "message_requests" },
    ])).toEqual(["direct_messages", "message_requests"]);
  });
  it("keeps several listeners on the same table together, and a single table on its original channel", () => {
    expect(splitBindingsByTable([
      { type: "postgres_changes", table: "orders" }, { type: "postgres_changes", table: "orders" },
    ])).toEqual(["orders"]);
  });
  it("keeps broadcast and presence listeners apart from table listeners", () => {
    expect(splitBindingsByTable([
      { type: "broadcast", table: undefined }, { type: "postgres_changes", table: "chat_messages" }, { type: "presence", table: undefined },
    ])).toEqual([null, "chat_messages"]);
  });
});
