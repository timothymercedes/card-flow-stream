import { useEffect, useState } from "react";
import { browserPreviewIsViewOnly, PREVIEW_READ_ONLY_MESSAGE } from "@/lib/previewReadOnly";
import { tx } from "@/lib/phase2Text";

/** Shown only in a preview that works on the live site's records. Rendered after hydration so the server page never differs. */
export function PreviewViewOnlyNotice() {
  const [show, setShow] = useState(false);
  useEffect(() => { setShow(browserPreviewIsViewOnly()); }, []);
  if (!show) return null;
  return <p role="status" data-testid="preview-view-only" title={tx(PREVIEW_READ_ONLY_MESSAGE)} className="border-b border-warning/40 bg-warning/15 px-3 py-1.5 text-center text-xs font-semibold">{tx("Preview: view-only. Nothing you do here is saved.")}</p>;
}
