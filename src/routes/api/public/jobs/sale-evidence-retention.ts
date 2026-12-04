import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

// Scheduled worker for Live Sale evidence. Only the platform scheduler may call it.
// It removes video files only, and only after the database re-checks delivery, the five days, case history and approvals.
export const Route = createFileRoute("/api/public/jobs/sale-evidence-retention")({
  server: { handlers: { POST: async ({ request }) => {
    const denied = await authenticateCronRequest(request);
    if (denied) return denied;
    try {
      const { runEvidenceRetention } = await import("@/lib/saleEvidence.server");
      const r = await runEvidenceRetention(50);
      return Response.json({ ok: true, flaggedMissing: r.flaggedMissing, checked: r.checked, deleted: r.deleted, refused: r.refused.length, retry: r.retry });
    } catch (e) {
      console.error("sale evidence retention", e);
      return Response.json({ ok: false }, { status: 500 });
    }
  } } },
});
