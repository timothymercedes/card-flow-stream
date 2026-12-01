import { describe, expect, it } from "vitest";
import { mayStartShow, obsEvidenceNoticeApplies, readObsEvidenceAck, saveObsEvidenceAck } from "./obsEvidenceNotice";

function memory() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } };
}
const T0 = Date.parse("2026-12-01T12:00:00Z");

describe("OBS sale-evidence notice", () => {
  it("a sale show on OBS cannot start until the seller acknowledges the notice", () => {
    expect(mayStartShow({ externalEncoder: true, isFlex: false, acknowledged: false })).toBe(false);
    expect(mayStartShow({ externalEncoder: true, isFlex: false, acknowledged: true })).toBe(true);
  });

  it("browser shows and Flex rooms are never held up by it", () => {
    expect(mayStartShow({ externalEncoder: false, isFlex: false, acknowledged: false })).toBe(true);
    expect(mayStartShow({ externalEncoder: true, isFlex: true, acknowledged: false })).toBe(true);
    expect(obsEvidenceNoticeApplies({ externalEncoder: false, isFlex: false })).toBe(false);
    expect(obsEvidenceNoticeApplies({ externalEncoder: true, isFlex: true })).toBe(false);
    expect(obsEvidenceNoticeApplies({ externalEncoder: true, isFlex: false })).toBe(true);
  });

  it("an acknowledgment belongs to one seller, can be withdrawn and lapses after twelve hours", () => {
    const store = memory();
    expect(readObsEvidenceAck("seller-a", store, T0)).toBe(false);
    saveObsEvidenceAck("seller-a", store, true, T0);
    expect(readObsEvidenceAck("seller-a", store, T0 + 60_000)).toBe(true);
    expect(readObsEvidenceAck("seller-b", store, T0 + 60_000)).toBe(false);
    expect(readObsEvidenceAck("seller-a", store, T0 + 12 * 3_600_000)).toBe(false);
    saveObsEvidenceAck("seller-a", store, false, T0);
    expect(readObsEvidenceAck("seller-a", store, T0 + 60_000)).toBe(false);
  });

  it("is never treated as acknowledged without a signed-in seller, without storage, or from a tampered value", () => {
    const store = memory();
    saveObsEvidenceAck(undefined, store, true, T0);
    expect(readObsEvidenceAck(undefined, store, T0)).toBe(false);
    expect(readObsEvidenceAck("seller-a", null, T0)).toBe(false);
    store.setItem("pbl-obs-evidence-ack:seller-a", "true");
    expect(readObsEvidenceAck("seller-a", store, T0)).toBe(false);
    store.setItem("pbl-obs-evidence-ack:seller-a", String(T0 + 86_400_000));
    expect(readObsEvidenceAck("seller-a", store, T0)).toBe(false);
  });
});
