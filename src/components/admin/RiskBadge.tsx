export function RiskBadge({ score, tier }: { score: number; tier: "low" | "medium" | "high" }) {
  const tone = tier === "high" ? "bg-destructive/20 text-destructive" : tier === "medium" ? "bg-warning/20 text-warning" : "bg-primary/15 text-primary";
  return <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold capitalize ${tone}`}>{score} · {tier}</span>;
}
