import { describe, expect, it } from "vitest";
import { cameraFailureDetail, micProblem, openCameraWithOptionalMic } from "@/lib/cameraOpen";
import { broadcastBlockReason, cameraHelp, cameraProblem } from "@/lib/liveCameraManager";

const fail = (name: string, message = "") => Object.assign(new Error(message), { name });
const stream = (id: string) => ({ id }) as unknown as MediaStream;

/** A device as the browser behaves: the whole request fails when either the camera or the microphone cannot open. */
function device(state: { camera?: Error; mic?: Error; savedMicGone?: boolean }) {
  const calls: MediaStreamConstraints[] = [];
  const request = async (c: MediaStreamConstraints) => {
    calls.push(c);
    if (state.camera) throw state.camera;
    if (c.audio) {
      if (state.savedMicGone && typeof c.audio === "object" && c.audio.deviceId !== undefined) throw fail("OverconstrainedError");
      if (state.mic) throw state.mic;
      return stream("picture+sound");
    }
    return stream("picture");
  };
  return { request, calls };
}

describe("opening a camera with an optional microphone", () => {
  it("opens picture and sound together when both work", async () => {
    const d = device({});
    expect(await openCameraWithOptionalMic(d.request, true, true)).toEqual({ stream: stream("picture+sound"), micError: null });
    expect(d.calls).toHaveLength(1);
  });
  it.each(["NotFoundError", "NotAllowedError", "NotReadableError"])("still opens the camera when the microphone fails with %s", async (name) => {
    const d = device({ mic: fail(name) });
    const opened = await openCameraWithOptionalMic(d.request, { facingMode: "user" }, true);
    expect(opened.stream).toEqual(stream("picture"));
    expect((opened.micError as Error).name).toBe(name);
  });
  it("reports the camera's own failure, never the microphone's, when the camera cannot open", async () => {
    const d = device({ camera: fail("NotReadableError"), mic: fail("NotFoundError") });
    await expect(openCameraWithOptionalMic(d.request, true, true)).rejects.toMatchObject({ name: "NotReadableError" });
    expect(d.calls.at(-1)?.audio).toBe(false);
  });
  it("uses the default microphone when the saved one is no longer connected", async () => {
    const d = device({ savedMicGone: true });
    const opened = await openCameraWithOptionalMic(d.request, true, { deviceId: { exact: "old-mic" }, echoCancellation: true });
    expect(opened).toEqual({ stream: stream("picture+sound"), micError: null });
    expect(d.calls[1]?.audio).toEqual({ echoCancellation: true });
  });
  it("asks once, for the picture only, when no sound is wanted", async () => {
    const d = device({ mic: fail("NotFoundError") });
    expect((await openCameraWithOptionalMic(d.request, true, false)).micError).toBeNull();
    expect(d.calls).toEqual([{ video: true, audio: false }]);
  });
  it("names the microphone's problem", () => {
    expect(micProblem(fail("NotAllowedError"))).toBe("blocked");
    expect(micProblem(fail("NotFoundError"))).toBe("not_found");
    expect(micProblem(fail("NotReadableError"))).toBe("busy");
  });
});

describe("camera error messages tell the four failures apart", () => {
  it("permission refused on the site, by the computer, or inside a preview frame", () => {
    expect(cameraProblem(fail("NotAllowedError", "Permission denied"))).toBe("blocked");
    expect(cameraProblem(fail("NotAllowedError", "Permission denied by system"))).toBe("system_blocked");
    expect(cameraProblem(fail("NotAllowedError", "Permission denied"), { embedded: true })).toBe("embedded");
    expect(cameraHelp("system_blocked").steps.join(" ")).toMatch(/Privacy/);
  });
  it("no camera on the device is not the same as one chosen camera being gone", () => {
    expect(cameraProblem(fail("NotFoundError"), { requestedDevice: false })).toBe("no_camera");
    expect(cameraProblem(fail("NotFoundError"), { requestedDevice: true })).toBe("not_found");
    expect(cameraProblem(fail("OverconstrainedError"), { requestedDevice: false })).toBe("not_found");
    expect(cameraHelp("no_camera").title).toMatch(/not showing any camera/);
    expect(cameraHelp("no_camera").steps.join(" ")).not.toMatch(/Reconnect|Replace/);
  });
  it("a camera held by another program is a conflict", () => {
    expect(cameraProblem(fail("NotReadableError", "Could not start video source"))).toBe("busy");
  });
});

describe("why a round cannot start (the rule itself is unchanged)", () => {
  const base = { cameras: 1, camerasWithPicture: 1, publishState: "idle" as const, everConnected: false };
  it("says there is no camera before it says anything about the connection", () => {
    expect(broadcastBlockReason({ ...base, cameras: 0, camerasWithPicture: 0, publishState: "reconnecting" })).toMatch(/No camera is on/);
  });
  it("separates a stopped camera, a connection that never worked and one that dropped", () => {
    expect(broadcastBlockReason({ ...base, camerasWithPicture: 0 })).toMatch(/stopped sending a picture/);
    expect(broadcastBlockReason({ ...base, publishState: "reconnecting" })).toMatch(/has not been able to connect to the video service/);
    expect(broadcastBlockReason({ ...base, publishState: "reconnecting", everConnected: true })).toMatch(/not reaching viewers right now/);
    expect(broadcastBlockReason({ ...base, publishState: "connecting" })).toMatch(/still connecting/);
  });
});

describe("what the browser itself reported for a camera that would not open", () => {
  const devices = [{ kind: "videoinput", label: "Private Cam Model X" }, { kind: "videoinput", label: "" }, { kind: "audioinput", label: "Mic" }];
  it("gives the error, this site's permission and the devices offered, without device names", async () => {
    const detail = await cameraFailureDetail(fail("NotReadableError", "Could not start video source"), {
      permissions: { query: async () => ({ state: "granted" }) }, mediaDevices: { enumerateDevices: async () => devices },
    });
    expect(detail).toBe("NotReadableError: Could not start video source · camera permission for this site: granted · cameras offered: 2 (1 readable), microphones offered: 1");
    expect(detail).not.toContain("Private Cam");
  });
  it("still answers when the browser reports neither permission nor devices", async () => {
    const detail = await cameraFailureDetail(fail("NotAllowedError", "Permission denied"), {
      permissions: { query: async () => { throw new TypeError("unsupported"); } }, mediaDevices: { enumerateDevices: async () => { throw new Error("refused"); } },
    });
    expect(detail).toBe("NotAllowedError: Permission denied · camera permission for this site: not reported · not reported");
  });
});
