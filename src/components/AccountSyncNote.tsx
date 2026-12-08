import { useAccountSyncStatus } from "@/hooks/useAccountSync";

/** Says truthfully where a member's choices are kept: the account only when the database confirmed it. */
export function AccountSyncNote({ what, className = "text-xs text-muted-foreground" }: { what: string; className?: string }) {
  const status = useAccountSyncStatus();
  if (status === "checking") return null;
  return <p className={className} data-testid="account-sync-note">{status === "on"
    ? `${what} saved to your account and stay the same on your other devices.`
    : `${what} saved on this device. Saving to your account is built and waits for approval to be switched on.`}</p>;
}
