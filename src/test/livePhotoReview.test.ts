import { describe, expect, it } from "vitest";
import { photoReviewProblem, photoView } from "@/lib/livePhotoReview";

describe("live chat photo approval", () => {
  it("a waiting photo is shown only to the team and its sender", () => {
    expect(photoView("pending", { staff: true, own: false })).toBe("review");
    expect(photoView("pending", { staff: false, own: true })).toBe("own");
    expect(photoView("pending", { staff: false, own: false })).toBe("waiting");
  });
  it("an approved photo is shown to everyone", () => {
    expect(photoView("approved", { staff: false, own: false })).toBe("show");
    expect(photoView(null, { staff: false, own: false })).toBe("show");
  });
  it("a declined photo is shown to nobody, the team included", () => {
    expect(photoView("declined", { staff: true, own: false })).toBe("declined");
    expect(photoView("declined", { staff: false, own: true })).toBe("declined");
  });
  it("says plainly when the database step is not there yet", () => {
    expect(photoReviewProblem({ code: "PGRST202" })).toMatch(/waiting for the approved database update/);
  });
});
