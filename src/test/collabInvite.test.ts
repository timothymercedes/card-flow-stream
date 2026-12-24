import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ insert: vi.fn(), from: vi.fn(), notify: vi.fn() }));
vi.mock("@tanstack/react-query", () => ({ useMutation: (options: unknown) => options }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: () => mocks.notify }));
vi.mock("@/lib/activityNotify.functions", () => ({ notifyActivityFn: {} }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: mocks.from } }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
import { useCollabInvite } from "@/hooks/useCollabInvite";
function control() {
  return useCollabInvite("show", "host", "HostName") as unknown as { mutationFn: (target: { id: string; username: string }) => Promise<unknown> };
}
describe("shared live invitation control", () => {
  beforeEach(() => { vi.clearAllMocks(); mocks.from.mockReturnValue({ insert: mocks.insert }); mocks.insert.mockResolvedValue({ error: null }); mocks.notify.mockResolvedValue({}); });
  it("sends without a browser verification lookup and only then announces", async () => {
    await control().mutationFn({ id: "member", username: "MemberName" });
    expect(mocks.from).toHaveBeenCalledTimes(1);
    expect(mocks.from).toHaveBeenCalledWith("stream_collab_invites");
    expect(mocks.insert).toHaveBeenCalledWith(expect.objectContaining({ stream_id: "show", host_id: "host", invitee_id: "member" }));
    expect(mocks.notify).toHaveBeenCalledTimes(1);
  });
  it("keeps server age verification authoritative and sends no success notice on refusal", async () => {
    mocks.insert.mockResolvedValue({ error: { message: "Only verified users can collab" } });
    await expect(control().mutationFn({ id: "member", username: "MemberName" })).rejects.toThrow("Only age-verified (18+) members can collab.");
    expect(mocks.notify).not.toHaveBeenCalled();
  });
  it("does not invite the host to their own show", async () => {
    await expect(control().mutationFn({ id: "host", username: "HostName" })).rejects.toThrow("That's you");
    expect(mocks.insert).not.toHaveBeenCalled();
  });
});