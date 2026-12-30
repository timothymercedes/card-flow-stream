// Server-only gate: in a preview that works on the live site's records, only actions that read are run.
import { createMiddleware } from "@tanstack/react-start";
import { isReadAction, PREVIEW_READ_ONLY_MESSAGE } from "./previewReadOnly";

export const refusePreviewChanges = createMiddleware({ type: "function" }).server(async ({ next, serverFnMeta }) => {
  const { previewOnLiveRecords } = await import("./paymentClients.server");
  // previewOnLiveRecords answers true only when the address is positively a preview; the published site never stops here.
  if (previewOnLiveRecords() && !isReadAction(serverFnMeta?.name)) throw new Error(PREVIEW_READ_ONLY_MESSAGE);
  return next();
});
