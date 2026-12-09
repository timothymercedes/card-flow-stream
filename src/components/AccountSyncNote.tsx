import { retryAccountSync, useAccountSyncStatus } from "@/hooks/useAccountSync";
import { Button } from './ui/button';
import { tx, useTxLanguage } from '@/lib/phase2Text';

/** Says truthfully where a member's choices are kept: the account only when the database confirmed it. */
export function AccountSyncNote({ className = "text-xs text-muted-foreground" }: { what: string; className?: string }) {
  useTxLanguage();
  const status = useAccountSyncStatus();
  if (status === "checking") return null;
  if (status === 'error') return <div className={className} data-testid="account-sync-note" role="alert"><p>{tx('Your latest changes are only on this device. Account saving failed.')}</p><Button variant="outline" size="sm" className="mt-2" onClick={() => void retryAccountSync()}>{tx('Retry account saving')}</Button></div>;
  return <p role="status" className={className} data-testid="account-sync-note">{status === 'saving' ? tx('Saving your changes to your account…') : status === 'on' ? tx('Your changes are saved to your account and synchronized across devices.') : tx('Account saving is not available. Your changes remain on this device.')}</p>;
}
