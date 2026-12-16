// One signal for "a member's picture, name or store look changed": this tab hears the window event, the member's
// other tabs hear it through a BroadcastChannel, and other devices pick it up from the account's live profile row.
import { forgetSellerIdentities } from "@/lib/sellerIdentity";

export const PROFILE_CHANGED_EVENT = "pb:profile-changed";
const CHANNEL = "pb-profile-changed";
let relay: BroadcastChannel | null = null;
let wired = false;
// True only while this tab is replaying another tab's announcement, so it is never sent back (no echo between tabs).
let fromRelay = false;

/** Wire once (the auth provider does it): forget cached identities first, then re-announce to this tab's listeners. */
export function wireProfileChanged(onChanged: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const local = () => { forgetSellerIdentities(); onChanged(); if (!fromRelay) relay?.postMessage("changed"); };
  window.addEventListener(PROFILE_CHANGED_EVENT, local);
  if (!wired && typeof BroadcastChannel !== "undefined") {
    wired = true;
    relay = new BroadcastChannel(CHANNEL);
    relay.onmessage = () => { fromRelay = true; try { window.dispatchEvent(new Event(PROFILE_CHANGED_EVENT)); } finally { fromRelay = false; } };
  }
  return () => { window.removeEventListener(PROFILE_CHANGED_EVENT, local); };
}

export const announceProfileChanged = (): void => { if (typeof window !== "undefined") window.dispatchEvent(new Event(PROFILE_CHANGED_EVENT)); };
