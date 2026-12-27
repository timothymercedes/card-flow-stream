import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const deviceId = z.string().uuid().nullable();

export const listTrustedDevicesFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ deviceId }).parse(d))
  .handler(async ({ data, context }) => {
    const { listTrustedDevices } = await import("./trustedDevices.server");
    return { devices: await listTrustedDevices(context.userId, data.deviceId) };
  });

export const forgetTrustedDeviceFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ ref: z.string().regex(/^[0-9a-f]{16}$/), deviceId }).parse(d))
  .handler(async ({ data, context }) => {
    const { forgetTrustedDevice } = await import("./trustedDevices.server");
    return forgetTrustedDevice(context.userId, data.ref, data.deviceId);
  });
