import { useState } from "react";
import { toast } from "sonner";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { DepartmentPhoto } from "@/components/DepartmentPhoto";
import { orderedDepartments, interestDepartments, mergeDepartmentInterests } from "@/lib/departmentInterests";
import { departmentDisplayLabel } from "@/lib/departmentPhotography";
import { CARD_INTERESTS, FRANCHISE_INTERESTS, ONBOARDING_REASONS, SPORTS_INTERESTS, mergePersonalizationInterests, selectedPersonalizationTopics, type PersonalizationOption } from "@/lib/personalizationChoices";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { tx, useTxLanguage } from "@/lib/phase2Text";

function toggleValue(list: readonly string[], value: string): string[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

function InterestChips({ options, picked, busy, onToggle }: { options: readonly PersonalizationOption[]; picked: readonly string[]; busy: boolean; onToggle: (value: string) => void }) {
  return <div className="flex flex-wrap gap-2">{options.map((option) => {
    const selected = picked.includes(option.value);
    return <button key={option.value} type="button" aria-pressed={selected} disabled={busy} onClick={() => onToggle(option.value)}
      className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 py-2 text-left text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 ${selected ? "border-primary bg-primary/10 text-primary" : "border-border bg-card text-foreground hover:border-primary/50"}`}>
      {option.emoji && <span aria-hidden="true">{option.emoji}</span>}{tx(option.label)}
    </button>;
  })}</div>;
}

/** `completes` marks personalization as done on the account, which also removes the Home banner on every device. */
export function DepartmentInterestPicker({ onDone, onSkip, onboarding = false, completes = true, detailed = false }: { onDone?: () => void; onSkip?: () => void; onboarding?: boolean; completes?: boolean; detailed?: boolean }) {
  useTxLanguage();
  const { user, profile } = useAuth();
  const existingInterests = profile?.interests ?? [];
  const [picked, setPicked] = useState<string[]>(onboarding ? [] : interestDepartments(existingInterests));
  const [topics, setTopics] = useState<string[]>(detailed && !onboarding ? selectedPersonalizationTopics(existingInterests) : []);
  const [reasons, setReasons] = useState<string[]>(detailed && !onboarding ? [...(profile?.onboarding_reasons ?? [])] : []);
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!user || busy) return;
    setBusy(true);
    const interests = onboarding ? picked : detailed
      ? mergePersonalizationInterests(existingInterests, picked, topics)
      : mergeDepartmentInterests(existingInterests, picked);
    const { error } = await supabase.from("profiles").update({
      interests,
      ...(detailed && !onboarding ? { onboarding_reasons: reasons } : {}),
      ...(onboarding || completes ? { onboarding_completed: true } : {}),
    }).eq("id", user.id);
    setBusy(false);
    if (error) { toast.error(tx("Your interests could not be saved. Please try again.")); return; }
    toast.success(tx(detailed ? "Your personalization is saved" : "Interests saved"));
    window.dispatchEvent(new Event("pb:profile-changed"));
    onDone?.();
  }

  const choiceCount = picked.length + topics.length + reasons.length;
  return <section className="space-y-5 pb-24 lg:pb-0" aria-label={tx("Personalize your experience")}>
    <div>
      <h1 className="text-2xl font-bold">{tx(detailed ? "Make PullBid Live yours" : "What are you into?")}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{tx(detailed ? "Choose departments, cards, sports, franchises and how you want to use PullBid Live. You can change these anytime." : "Choose your interests. You can change these anytime.")}</p>
      {detailed && <p className="mt-2 text-xs text-muted-foreground">{tx("Your choices guide recommendations and Quick Access. Every department stays available.")}</p>}
    </div>

    <div className="space-y-3">
      <h2 className="text-sm font-bold">{tx("Departments")}</h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{orderedDepartments(existingInterests).map((d) => <label key={d.value} className={`group relative min-w-0 cursor-pointer overflow-hidden rounded-lg border-2 bg-card focus-within:ring-2 focus-within:ring-ring ${picked.includes(d.value) ? "border-primary" : "border-border"}`}>
        <DepartmentPhoto value={d.value} className="aspect-[16/10] w-full" />
        <Checkbox aria-label={tx(departmentDisplayLabel(d))} checked={picked.includes(d.value)} disabled={busy} onCheckedChange={(checked) => {
          setPicked((previous) => checked ? [...previous, d.value] : previous.filter((v) => v !== d.value));
          if (!checked && d.value === "collectibles") setTopics([]);
        }} className="absolute right-3 top-3 h-6 w-6 bg-background" />
        <span className="block p-3 text-sm font-semibold">{tx(departmentDisplayLabel(d))}</span>
      </label>)}</div>
    </div>

    {detailed && !onboarding && <>
      <div className="space-y-3 border-t border-border pt-5">
        <div><h2 className="text-sm font-bold">{tx("Cards & collectibles")}</h2><p className="mt-1 text-xs text-muted-foreground">{tx("Pick the kinds of cards and collectibles you want to discover.")}</p></div>
        <InterestChips options={CARD_INTERESTS} picked={topics} busy={busy} onToggle={(value) => { setTopics((previous) => toggleValue(previous, value)); setPicked((previous) => previous.includes("collectibles") ? previous : [...previous, "collectibles"]); }} />
      </div>
      <div className="space-y-3 border-t border-border pt-5">
        <h2 className="text-sm font-bold">{tx("Sports cards & leagues")}</h2>
        <InterestChips options={SPORTS_INTERESTS} picked={topics} busy={busy} onToggle={(value) => { setTopics((previous) => toggleValue(previous, value)); setPicked((previous) => previous.includes("collectibles") ? previous : [...previous, "collectibles"]); }} />
      </div>
      <div className="space-y-3 border-t border-border pt-5">
        <h2 className="text-sm font-bold">{tx("Franchises & series")}</h2>
        <InterestChips options={FRANCHISE_INTERESTS} picked={topics} busy={busy} onToggle={(value) => { setTopics((previous) => toggleValue(previous, value)); setPicked((previous) => previous.includes("collectibles") ? previous : [...previous, "collectibles"]); }} />
      </div>
      <div className="space-y-3 border-t border-border pt-5">
        <div><h2 className="text-sm font-bold">{tx("What would you like to do?")}</h2><p className="mt-1 text-xs text-muted-foreground">{tx("Pick as many as you like. This does not limit what you can do.")}</p></div>
        <InterestChips options={ONBOARDING_REASONS.map((r) => ({ value: r.key, label: r.label, emoji: r.emoji }))} picked={reasons} busy={busy} onToggle={(value) => setReasons((previous) => toggleValue(previous, value))} />
      </div>
    </>}

    <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
      <p aria-live="polite" className="mr-auto text-sm text-muted-foreground">{tx(detailed ? "{{count}} choices selected" : "{{count}} interests selected", { count: choiceCount })}</p>
      {onSkip && <Button variant="ghost" disabled={busy} onClick={onSkip}>{tx("Skip for now")}</Button>}
      <Button disabled={busy} onClick={() => void save()}>{busy ? tx("Saving…") : tx(detailed ? "Save my personalization" : "Save interests")}</Button>
    </div>
  </section>;
}
