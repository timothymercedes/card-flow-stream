import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const note = z.string().trim().min(5).max(1000);

export const recordSessionSignalFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ deviceId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { getRequest, getRequestIP, getRequestHeader } = await import("@tanstack/react-start/server");
    const { recordSessionSignal } = await import("./accountSecurity.server");
    const { requestNetworkAddress } = await import("./loginAlert");
    const cf = (getRequest() as any)?.cf ?? {};
    const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 80) : null);
    const num = (v: unknown) => (v == null || v === "" || Number.isNaN(Number(v)) ? null : Number(v));
    try {
      return await recordSessionSignal({
        userId: context.userId,
        deviceId: data.deviceId,
        ip: requestNetworkAddress(getRequestHeader("cf-connecting-ip"), getRequestIP({ xForwardedFor: true })),
        userAgent: getRequestHeader("user-agent") ?? null,
        country: (cf.country ?? getRequestHeader("cf-ipcountry") ?? null) as string | null,
        lat: num(cf.latitude ?? getRequestHeader("cf-iplatitude")),
        lon: num(cf.longitude ?? getRequestHeader("cf-iplongitude")),
        region: text(cf.regionCode ?? cf.region ?? getRequestHeader("cf-region-code") ?? getRequestHeader("cf-region")),
        city: text(cf.city ?? getRequestHeader("cf-ipcity")),
      });
    } catch (e) {
      console.error("session signal failed", (e as Error)?.message);
      return { recorded: false };
    }
  });

export const getPromotionOverviewFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { promotionOverview } = await import("./accountSecurity.server");
    return promotionOverview(context.userId);
  });

export const enrollSellerFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ user: z.string().trim().min(2).max(80), note }).parse(d))
  .handler(async ({ data, context }) => {
    const { enrollSeller } = await import("./accountSecurity.server");
    return enrollSeller(context.userId, data.user, data.note);
  });

export const activateEnrollmentFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid(), note }).parse(d))
  .handler(async ({ data, context }) => {
    const { activateEnrollment } = await import("./accountSecurity.server");
    return activateEnrollment(context.userId, data.id, data.note);
  });

export const setEnrollmentStatusFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid(), status: z.enum(["revoked", "eligible"]), note }).parse(d))
  .handler(async ({ data, context }) => {
    const { setEnrollmentStatus } = await import("./accountSecurity.server");
    return setEnrollmentStatus(context.userId, data.id, data.status, data.note);
  });

export const resolveLinkReviewFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid(), status: z.enum(["false_positive", "confirmed_duplicate"]), note }).parse(d))
  .handler(async ({ data, context }) => {
    const { resolveLinkReview } = await import("./accountSecurity.server");
    return resolveLinkReview(context.userId, data.id, data.status, data.note);
  });

export const resolveSecurityEventFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid(), note }).parse(d))
  .handler(async ({ data, context }) => {
    const { resolveSecurityEvent } = await import("./accountSecurity.server");
    return resolveSecurityEvent(context.userId, data.id, data.note);
  });
