// Viewer photos in Live chat wait for the host or an active moderator (Owner rule, Dec 21 2026).
// "show": everyone sees it. "review": the team sees it with Approve / Decline. "own": the sender sees their own
// waiting photo. "waiting": everyone else sees only a notice. "declined": nobody sees the picture.
export type PhotoView = "show" | "review" | "own" | "waiting" | "declined";

export function photoView(status: string | null | undefined, viewer: { staff: boolean; own: boolean }): PhotoView {
  if (status === "declined") return "declined";
  if (status === "pending") return viewer.staff ? "review" : viewer.own ? "own" : "waiting";
  // Approved, or a photo from before approval existed.
  return "show";
}

export function photoReviewProblem(error: { code?: string | null; message?: string | null } | null | undefined): string {
  if (!error) return "The photo decision could not be saved. Please try again.";
  if (error.code === "PGRST202" || /could not find the function/i.test(error.message ?? "")) return "Photo approval is waiting for the approved database update.";
  if (/host or an active moderator/i.test(error.message ?? "")) return "Only this show's host or an active moderator can review photos.";
  if (/no longer available/i.test(error.message ?? "")) return "That photo is no longer available.";
  return "The photo decision could not be saved. Please try again.";
}
