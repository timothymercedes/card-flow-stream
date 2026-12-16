import { createServerFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { createHash } from "node:crypto";
import { assertStaffCodeUnlocked } from "./staffCode.server";
import { attributeReferral, decideAgreement, founderProgramStatus, joinFounder, myFounder, openFounderCase, ownerAccount, ownerCreateReport, ownerDecideCase, ownerDirectory, ownerFounder, ownerFounderAction, ownerGetReport, ownerLists, ownerOverview, ownerPublishAgreement, ownerSetSettings, ownerSetVerification, ownerSimulateTransfer, ownerVoidReferral, requestWithdrawal } from "./founderProgram.server";

const reason = z.string().trim().min(5).max(500);
const filter = z.object({ q: z.string().max(120), reason: z.string().max(40), status: z.string().max(40), tier: z.string().max(20), from: z.string().max(10).nullable(), to: z.string().max(10).nullable(),
  founderId: z.string().uuid().nullable(), minCents: z.number().int().nullable(), maxCents: z.number().int().nullable(), page: z.number().int() });
/** What is kept as proof of an acceptance: when, and a one-way fingerprint of the browser. No IP address or raw device data. */
const evidence = () => ({ at: new Date().toISOString(), via: "web", browser: createHash("sha256").update(getRequestHeader("user-agent") ?? "").digest("hex").slice(0, 16) });

/** Anyone: whether joining is open and the true number of spots left. */
export const getFounderProgramStatusFn = createServerFn({ method: "GET" }).handler(async () => founderProgramStatus());

/** The signed-in member's own Founder dashboard. */
export const getMyFounderFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => myFounder(context.userId));
export const joinFounderFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ agreementVersion: z.number().int().positive().nullable() }).parse(d))
  .handler(async ({ data, context }) => joinFounder(context.userId, data.agreementVersion, evidence()));
export const attributeFounderReferralFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ code: z.string().trim().regex(/^[A-Za-z0-9]{6,12}$/) }).parse(d))
  .handler(async ({ data, context }) => attributeReferral(context.userId, data.code));
export const decideFounderAgreementFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ version: z.number().int().positive(), decision: z.enum(["accepted", "declined"]) }).parse(d))
  .handler(async ({ data, context }) => decideAgreement(context.userId, data.version, data.decision, evidence()));
export const requestFounderWithdrawalFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ amountCents: z.number().int().positive().max(100_000_00), key: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => requestWithdrawal(context.userId, data.amountCents, data.key));
export const openFounderCaseFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ kind: z.enum(["founder_dispute", "reinstatement_request"]), summary: z.string().trim().min(10).max(2000) }).parse(d))
  .handler(async ({ data, context }) => openFounderCase(context.userId, data.kind, data.summary));

// Owner only. Each one needs the Owner role and an unlocked personal staff code; the database checks the Owner role again.
export const getFounderOverviewFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => { await assertStaffCodeUnlocked(context.supabase); return ownerOverview(context.userId); });
export const getFounderDirectoryFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ q: z.string().max(120), tier: z.string().max(20), status: z.string().max(40), page: z.number().int() }).parse(d))
  .handler(async ({ data, context }) => { await assertStaffCodeUnlocked(context.supabase); return ownerDirectory(context.userId, data); });
export const getFounderDetailFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ founderId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => { await assertStaffCodeUnlocked(context.supabase); return ownerFounder(context.userId, data.founderId); });
export const getFounderAccountFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => filter.parse(d))
  .handler(async ({ data, context }) => { await assertStaffCodeUnlocked(context.supabase); return ownerAccount(context.userId, data); });
export const getFounderListsFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => { await assertStaffCodeUnlocked(context.supabase); return ownerLists(context.userId); });
export const setFounderSettingsFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ patch: z.record(z.string().max(40), z.union([z.boolean(), z.number().int().min(0).max(100_000_000)])), reason }).parse(d))
  .handler(async ({ data, context }) => { await assertStaffCodeUnlocked(context.supabase); return ownerSetSettings(context.userId, data.patch, data.reason); });
export const publishFounderAgreementFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ title: z.string().trim().min(3).max(120), body: z.string().trim().min(50).max(60_000), effectiveAt: z.string().datetime() }).parse(d))
  .handler(async ({ data, context }) => { await assertStaffCodeUnlocked(context.supabase); return ownerPublishAgreement(context.userId, data.title, data.body, data.effectiveAt); });
export const founderOwnerActionFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ founderId: z.string().uuid(), action: z.enum(["fraud_hold", "clear_hold", "terminate_fraud", "reinstate", "revoke_recognition", "restore_recognition"]), reason }).parse(d))
  .handler(async ({ data, context }) => { await assertStaffCodeUnlocked(context.supabase); return ownerFounderAction(context.userId, data.founderId, data.action, data.reason); });
export const voidFounderReferralFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ referredId: z.string().uuid(), status: z.enum(["void_fraud", "void_related"]), reason }).parse(d))
  .handler(async ({ data, context }) => { await assertStaffCodeUnlocked(context.supabase); return ownerVoidReferral(context.userId, data.referredId, data.status, data.reason); });
export const setFounderVerificationFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ founderId: z.string().uuid(), identityVerified: z.boolean().optional(), taxStatus: z.enum(["not_collected", "collected", "verified"]).optional(), payoutVerified: z.boolean().optional(), reason }).parse(d))
  .handler(async ({ data, context }) => { await assertStaffCodeUnlocked(context.supabase); const { founderId, reason: why, ...patch } = data; return ownerSetVerification(context.userId, founderId, patch, why); });
/** A simulation only: plans the move and moves nothing. Real transfers are not available in this build. */
export const simulateFounderTransferFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ amountCents: z.number().int().positive().max(1_000_000_000), reason, key: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => { await assertStaffCodeUnlocked(context.supabase); return ownerSimulateTransfer(context.userId, data.amountCents, data.reason, data.key); });
export const decideFounderCaseFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ caseId: z.string().uuid(), status: z.enum(["cleared", "confirmed", "granted", "denied"]), resolution: reason }).parse(d))
  .handler(async ({ data, context }) => { await assertStaffCodeUnlocked(context.supabase); return ownerDecideCase(context.userId, data.caseId, data.status, data.resolution); });
export const createFounderReportFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ kind: z.enum(["full_account", "filtered_search", "founder", "evidence_package"]), format: z.enum(["pdf", "xlsx", "csv"]), founderId: z.string().uuid().nullable(), filter }).parse(d))
  .handler(async ({ data, context }) => { await assertStaffCodeUnlocked(context.supabase); return ownerCreateReport(context.userId, data); });
export const getFounderReportFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid(), format: z.enum(["pdf", "xlsx", "csv"]) }).parse(d))
  .handler(async ({ data, context }) => { await assertStaffCodeUnlocked(context.supabase); return ownerGetReport(context.userId, data.id, data.format); });
