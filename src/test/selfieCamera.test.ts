import { describe, expect, it } from "vitest";
import { cameraProblem, confirmMissing, deviceKind, SELFIE_CONSTRAINTS } from "@/lib/selfieCamera";

describe("safety selfie camera", () => {
  it("asks for the front camera first and never for audio", () => {
    const first = SELFIE_CONSTRAINTS[0]?.video as MediaTrackConstraints;
    expect(first.facingMode).toEqual({ ideal: "user" });
    expect(SELFIE_CONSTRAINTS.every((c) => c.audio === false)).toBe(true);
  });
  it("tells a refused permission apart from an embedded window", () => {
    expect(cameraProblem({ name: "NotAllowedError" }, false)).toBe("denied");
    expect(cameraProblem({ name: "NotAllowedError" }, true)).toBe("embedded");
    expect(cameraProblem({ name: "NotReadableError" }, false)).toBe("busy");
  });
  it("never calls a connected camera missing", () => {
    // A camera that rejects one requested setting is still a camera: the next, looser request is tried.
    expect(cameraProblem({ name: "OverconstrainedError" }, false)).toBe("failed");
    expect(cameraProblem({ name: "NotFoundError" }, false)).toBe("missing");
    expect(confirmMissing("missing", ["cam-1"])).toBe("listed_unavailable");
    expect(confirmMissing("missing", [])).toBe("missing");
    expect(confirmMissing("busy", ["cam-1"])).toBe("busy");
  });
  it("recognises iPhone (including iPad desktop mode), Android and computers", () => {
    expect(deviceKind("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", 5)).toBe("iphone");
    expect(deviceKind("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5)).toBe("iphone");
    expect(deviceKind("Mozilla/5.0 (Linux; Android 14; Pixel 8)", 5)).toBe("android");
    expect(deviceKind("Mozilla/5.0 (Windows NT 10.0; Win64; x64)", 0)).toBe("desktop");
  });
});
