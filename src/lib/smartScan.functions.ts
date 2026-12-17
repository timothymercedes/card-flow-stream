import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { smartScanInput } from "./smartScan";
import { packagePhotoInput } from "./packagePhoto";

export const verifySmartScan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => smartScanInput.parse(input))
  .handler(async ({ data, context }) => {
    const { completeSmartScan } = await import("./smartScan.server");
    return await completeSmartScan(context.supabase, context.userId, data);
  });

export const getSmartScanEvidence = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ orderIds: z.array(z.string().uuid()).max(200) }).strict().parse(input))
  .handler(async ({ data, context }) => {
    const { listSmartScan } = await import("./smartScan.server");
    return await listSmartScan(context.supabase, context.userId, data.orderIds);
  });

export const matchSmartScan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ orderId: z.string().uuid().nullable(), raw: z.string().min(6).max(120) }).strict().parse(input))
  .handler(async ({ data, context }) => {
    const { matchSmartScanBarcode } = await import("./smartScan.server");
    return await matchSmartScanBarcode(context.supabase, context.userId, data.orderId, data.raw);
  });

export const getSmartScanPreflight = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ orderId: z.string().uuid().nullable() }).strict().parse(input))
  .handler(async ({ data, context }) => {
    const { smartScanPreflight } = await import("./smartScan.server");
    return await smartScanPreflight(context.supabase, context.userId, data.orderId);
  });

const text = (max: number) => z.string().max(max);
export const reportSmartScanDiagnostics = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({
    orderId: z.string().uuid().nullable(), clientVersion: text(40), userAgent: text(300), camera: text(120), resolution: text(40), decoder: text(80),
    frames: z.number().int().min(0).max(1_000_000), avgFrameMs: z.number().int().min(0).max(600_000), reads: z.number().int().min(0).max(100_000),
    lastFormat: text(60), lastLength: z.number().int().min(0).max(200), stillAttempts: z.number().int().min(0).max(1000), outcome: text(200), cameraError: text(200),
  }).strict().parse(input))
  .handler(async ({ data, context }) => {
    const { recordSmartScanDiagnostics } = await import("./smartScan.server");
    return await recordSmartScanDiagnostics(context.userId, data);
  });

export const saveSmartScanPackagePhoto = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => packagePhotoInput.parse(input))
  .handler(async ({ data, context }) => {
    const { attachPackagePhoto } = await import('./smartScan.server');
    return await attachPackagePhoto(context.supabase, context.userId, data);
  });
