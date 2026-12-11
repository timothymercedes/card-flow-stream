import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { TICKET_ACTIONS } from "./ticketCases";

export const listTicketCasesFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => { const { ticketList } = await import("./ticketCases.server"); return ticketList(context.userId); });

export const getTicketCaseFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ ticketId: z.string().uuid() }).strict().parse(d))
  .handler(async ({ data, context }) => { const { ticketCase } = await import("./ticketCases.server"); return ticketCase(context.userId, data.ticketId); });

export const ticketStepFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ ticketId: z.string().uuid(), action: z.enum(TICKET_ACTIONS as unknown as [string, ...string[]]), note: z.string().max(2000).default("") }).strict().parse(d))
  .handler(async ({ data, context }) => { const { ticketStep } = await import("./ticketCases.server"); return ticketStep(context.userId, data.ticketId, data.action as (typeof TICKET_ACTIONS)[number], data.note); });

export const getStaffCaseLoadFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => { const { staffCaseLoad } = await import("./ticketCases.server"); return staffCaseLoad(context.userId); });

export const getMemberActivitySummaryFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ memberId: z.string().uuid() }).strict().parse(d))
  .handler(async ({ data, context }) => { const { memberActivitySummary } = await import("./ticketCases.server"); return memberActivitySummary(context.userId, data.memberId); });
