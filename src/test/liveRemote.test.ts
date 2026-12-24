import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { commandApplies, parseRemoteCommand, parseRemoteState, remoteTopic } from "@/lib/liveRemote";

describe("Companion Mode camera control", () => {
  it("accepts only layout, main camera, microphone and hello requests", () => {
    expect(parseRemoteCommand({ kind: "scene", scene: "grid" })).toEqual({ kind: "scene", scene: "grid" });
    expect(parseRemoteCommand({ kind: "main", key: "cam-1" })).toEqual({ kind: "main", key: "cam-1" });
    expect(parseRemoteCommand({ kind: "mic", muted: true })).toEqual({ kind: "mic", muted: true });
    expect(parseRemoteCommand({ kind: "hello" })).toEqual({ kind: "hello" });
    for (const bad of [null, "stop", { kind: "stop" }, { kind: "end" }, { kind: "takeover" }, { kind: "scene", scene: "freeform" }, { kind: "main", key: "a b<script>" }, { kind: "mic", muted: "yes" }]) {
      expect(parseRemoteCommand(bad)).toBeNull();
    }
  });
  it("ignores a main-camera request for a camera the broadcasting device does not have", () => {
    expect(commandApplies({ kind: "main", key: "gone" }, ["a", "b"])).toBe(false);
    expect(commandApplies({ kind: "main", key: "b" }, ["a", "b"])).toBe(true);
    expect(commandApplies({ kind: "scene", scene: "solo" }, [])).toBe(true);
  });
  it("reads the camera list and drops malformed cameras", () => {
    const state = parseRemoteState({ scene: "split", micMuted: true, micAvailable: true, cameras: [{ key: "a", name: "Desk", state: "live", stateLabel: "Live", main: true }, { key: "bad key!" }, null] });
    expect(state).toEqual({ scene: "split", micMuted: true, micAvailable: true, cameras: [{ key: "a", name: "Desk", state: "live", stateLabel: "Live", main: true }] });
    expect(parseRemoteState({ scene: "weird", cameras: [] })).toBeNull();
  });
  it("derives the channel from the private broadcast address, so it differs per show and cannot be guessed without it", async () => {
    const a = await remoteTopic("show-1", "https://x/webRTC/publish/secret-a");
    expect(a).toMatch(/^live-remote-[0-9a-f]{64}$/);
    expect(a).not.toContain("secret-a");
    expect(await remoteTopic("show-1", "https://x/webRTC/publish/secret-b")).not.toBe(a);
    expect(await remoteTopic("show-2", "https://x/webRTC/publish/secret-a")).not.toBe(a);
    expect(await remoteTopic("show-1", null)).toBeNull();
  });
  it("a device that is not broadcasting is never offered Flex camera setup, which replaces the broadcast address", () => {
    const page = readFileSync("src/routes/live.$id.tsx", "utf8");
    expect(page).toMatch(/const flexNeedsCameraSetup =[\s\S]{0,160}companionState === "host"/);
    expect(page).not.toContain('if (companionMode) takeOverBroadcast(); return;');
  });
});
