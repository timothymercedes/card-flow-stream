// Staff Help & Training: practical guides for each management task, shown according to staff role (pure, client-safe).
// Guides describe how to use the existing tools and repeat only approved platform rules. They contain no Owner business
// strategy, company financial information or fraud-detection methods.
import type { StaffRole } from "./staffPortal";

export type TrainingGuide = { key: string; title: string; summary: string; roles: readonly StaffRole[]; tool?: string; steps: readonly string[]; remember: readonly string[] };
const ALL: readonly StaffRole[] = ["owner", "admin", "moderator", "support"];
const REVIEW: readonly StaffRole[] = ["owner", "admin", "moderator"];
const LEAD: readonly StaffRole[] = ["owner", "admin"];

export const TRAINING_GUIDES: readonly TrainingGuide[] = [
  { key: "reports", title: "How to review reports", summary: "Read a report, check what was reported and record a fair outcome.", roles: REVIEW, tool: "mod_reports", steps: [
    "Open Reports and choose a case that is new or assigned to you.",
    "Read the report reason and description, then open the reported listing, post, live show or member.",
    "Check the member's earlier reports and any restrictions already in force.",
    "If you need more, ask the member for information or evidence before deciding.",
    "Record your decision with the reason. The reason is kept in the case history.",
  ], remember: ["Never tell a reported member who reported them.", "A report is a claim, not proof. Decide on what you can verify."] },
  { key: "support", title: "How to respond to support tickets", summary: "Answer members clearly and move a ticket to the right place.", roles: ALL, tool: "support", steps: [
    "Open Support and start with urgent and high-priority tickets, then the oldest.",
    "Read the whole conversation before replying, including what the help assistant already told the member.",
    "Use Order lookup when the ticket is about an order.",
    "Reply in plain words: what happened, what you did, what the member should do next.",
    "Mark the ticket resolved only when the member's problem is dealt with. If it is outside your role, escalate it.",
  ], remember: ["Never ask a member for their password or a sign-in code.", "Do not promise refunds, payouts or decisions that someone else must approve."] },
  { key: "members", title: "How to investigate members", summary: "Use the member management profile to see one account's full history.", roles: LEAD, tool: "mod_users", steps: [
    "Open Members and search by username, store name or member ID.",
    "Confirm you have the right account: check the registration date and store name.",
    "Read orders, listings, reports, disputes, restrictions and name history before forming a view.",
    "Add an internal note recording what you checked and why.",
  ], remember: ["Open private information only when a case needs it. Each time is recorded in the Private Access Log.", "Private conversations and identity documents are not part of a routine review."] },
  { key: "disputes", title: "How to handle disputes", summary: "Follow the dispute steps so both sides are heard within their response periods.", roles: LEAD, tool: "mod_disputes", steps: [
    "Open Disputes and read the buyer's claim and the order.",
    "Check that the other side has been asked to respond and that their response period has not ended.",
    "Review the evidence from both sides, including carrier tracking and live sale evidence where it exists.",
    "Record the first decision with a written reason. Refunds follow the approved refund order.",
  ], remember: ["Do not decide a dispute you are personally involved in. Pass it to another reviewer.", "Never close a dispute to make a list shorter. Close it when it is decided."] },
  { key: "evidence", title: "How to review evidence", summary: "Judge photos, videos, tracking and messages fairly.", roles: LEAD, tool: "evidence", steps: [
    "Open the evidence attached to the case and check when each item was added and by whom.",
    "Compare it with the order: item, date, address area and carrier scans.",
    "For live sales, open the recorded sale evidence for that order.",
    "Note in the case which evidence you relied on.",
  ], remember: ["Evidence is kept for the case. Do not download or share it outside the Management Center."] },
  { key: "appeals", title: "How to handle appeals", summary: "Appeals are reviewed by someone who did not make the earlier decision.", roles: LEAD, tool: "mod_disputes", steps: [
    "Open the appeal and confirm you did not make the decision being appealed.",
    "Read the appeal reason and any new evidence, then re-read the original case.",
    "Record your decision with a written reason.",
  ], remember: ["Each side has its own appeals, taken in order.", "The Owner makes the final appeal decision."] },
  { key: "escalate", title: "How to escalate cases", summary: "Pass a case upward when it is serious or outside your role.", roles: ALL, steps: [
    "Escalate when a case involves safety, suspected fraud, money, a legal demand or a decision your role cannot make.",
    "Write a short note: what the case is, what you checked and what you need decided.",
    "Tell the member their case is with a senior reviewer, without promising an outcome.",
  ], remember: ["Escalating is correct work, not a failure. A careful hand-over is better than a rushed decision."] },
  { key: "restrictions", title: "How to apply authorized restrictions", summary: "Use the restriction your role allows, with a recorded reason.", roles: LEAD, tool: "suspensions", steps: [
    "Confirm the facts in the case before restricting an account.",
    "Choose the lightest restriction that solves the problem and set its length.",
    "Write the reason. It is kept in the member's history and shown in appeals.",
  ], remember: ["A permanent ban needs human review of the case first.", "Never restrict an account because of its internet address alone."] },
  { key: "suspicious", title: "How to investigate suspicious activity", summary: "Review security alerts without assuming the worst.", roles: LEAD, tool: "fraud_security", steps: [
    "Open Security and start with the highest severity.",
    "Look at the alerts for one account together rather than one at a time.",
    "A new-device sign-in by itself is common. Look for it combined with a new country, a changed password, or unusual orders or payouts.",
    "Record what you found and mark the alert resolved only after you have reviewed it.",
  ], remember: ["Do not dismiss alerts in bulk to clear the list.", "If an account looks taken over, escalate it straight away."] },
  { key: "shipping", title: "How to handle shipping problems", summary: "Late shipments, tracking problems and shipping cost differences.", roles: LEAD, tool: "shipping-health", steps: [
    "Open Orders, then Shipping health, to see late or stuck shipments.",
    "Check the carrier tracking before contacting the seller or buyer.",
    "For a shipping cost difference, the seller can see the itemized amount and has 3 days to dispute it.",
    "Record what you told each side in the order or case notes.",
  ], remember: ["Label costs are private company information. Do not share them with members."] },
  { key: "timesheets", title: "How to use staff timesheets", summary: "Clock in, take breaks and ask for a correction.", roles: ALL, tool: "my-timesheet", steps: [
    "Open My timesheet and clock in when you start working.",
    "Start a break when you step away and end it when you return.",
    "Clock out when you finish.",
    "If a shift is wrong, request a correction with the right times and a reason.",
  ], remember: ["Idle time is shown for information. It is never deducted and never clocks you out."] },
  { key: "confidential", title: "How to protect confidential information", summary: "What you may open, and what stays private.", roles: ALL, steps: [
    "Open member information only for the case you are working on.",
    "Do not copy, screenshot or send member information outside the Management Center.",
    "Sign out on shared devices and keep your personal staff access code to yourself.",
    "If you see information you should not have access to, tell an Administrator or the Owner.",
  ], remember: ["Management access is for management duties only. Your personal account follows the same privacy and blocking rules as every member's."] },
];

/** The guides a staff role may read, optionally narrowed by the words typed in the training search. */
export function trainingFor(role: StaffRole | null, words = ""): TrainingGuide[] {
  if (!role) return [];
  const typed = words.toLowerCase().split(/\s+/).filter(Boolean);
  return TRAINING_GUIDES.filter((g) => g.roles.includes(role) && typed.every((w) => `${g.title} ${g.summary} ${g.steps.join(" ")} ${g.remember.join(" ")}`.toLowerCase().includes(w)));
}
