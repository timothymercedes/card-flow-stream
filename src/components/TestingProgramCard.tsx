import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { joinTestingProgram, myTesterStatus } from "@/lib/testers.functions";

/** Optional: an invitation code adds this account to the private testing program. The site itself needs no code. */
export function TestingProgramCard() {
  const qc = useQueryClient();
  const status = useServerFn(myTesterStatus), join = useServerFn(joinTestingProgram);
  const q = useQuery({ queryKey: ["my-tester-status"], retry: false, queryFn: () => status() });
  const [code, setCode] = useState("");
  const m = useMutation({
    mutationFn: (c: string) => join({ data: { code: c } }),
    onSuccess: (r) => {
      if (!r.ok) return void toast.error(r.reason === "invalid" ? "That invitation code isn't valid." : "That didn't work. Please try again.");
      toast.success("You're in the testing program.");
      setCode("");
      void qc.invalidateQueries({ queryKey: ["my-tester-status"] });
    },
    onError: () => toast.error("That didn't work. Please try again."),
  });
  return (
    <section className="pb-panel mt-4 p-4" aria-labelledby="testing-program-title" data-testid="testing-program">
      <h2 id="testing-program-title" className="text-sm font-bold">Private testing program</h2>
      {q.data?.tester ? (
        <p className="mt-1 text-sm text-muted-foreground" data-testid="testing-program-member">This account is a tester. Its listings, posts and test orders are visible only to other testers and PullBid Live staff.</p>
      ) : (
        <>
          <p className="mt-1 text-sm text-muted-foreground">You don't need this to use PullBid Live. If you were invited to help test new features, enter your invitation code. Tester accounts are kept separate from regular members.</p>
          <form className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] gap-2" onSubmit={(e) => { e.preventDefault(); if (code.trim()) m.mutate(code.trim()); }}>
            <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="ABCD-1234" aria-label="Invitation code" maxLength={64} autoComplete="off" className="font-mono tracking-wider" />
            <Button type="submit" disabled={m.isPending || !code.trim()}>{m.isPending ? "Checking…" : "Join"}</Button>
          </form>
        </>
      )}
    </section>
  );
}
