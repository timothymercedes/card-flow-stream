import { StorageImage } from '@/components/StorageMedia';
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { X, Search, Radio, Users, Check, X as XIcon, Zap, Trash2, Plus, Send } from "lucide-react";
import { toast } from "sonner";
import type { KoIncomingRequest } from "@/hooks/useKoIncomingRequests";
import { loadFollowedSellerIds, loadKoLiveHosts, loadMyPendingKoRequests, sendKoRequest, answerKoRequest, searchKoPeople, loadKoFollowedPeople, type KoPerson } from "@/lib/koData";
import { KO_MAX_DESTS, KO_HOST_DESCRIPTION, koRequestState, rankKoSuggestions, searchKoHosts, type KoLiveHost, type KoCreator, koCreators, suggestedKoCreators } from "@/lib/koRules";

export type KODestination = { stream_id: string | null; seller_id: string; username: string; avatar_url: string | null; creator_handoff?: boolean };

const MAX_DESTS = KO_MAX_DESTS;
const MAX_MSG = 120;

export function KOModal({
  open,
  onClose,
  streamId,
  hostSellerId,
  hostUsername,
  hostAvatarUrl,
  streamLive,
  category,
  acceptsRequests,
  destinations,
  requests,
  onAcceptChange,
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  streamId: string;
  hostSellerId: string;
  hostUsername: string;
  hostAvatarUrl: string | null;
  /** Requests can only be sent while this show is live. */
  streamLive: boolean;
  category: string | null;
  acceptsRequests: boolean;
  destinations: KODestination[];
  requests: KoIncomingRequest[];
  /** Saves the choice on the account and applies it to this show; rejects when either fails. */
  onAcceptChange: (on: boolean) => Promise<void>;
  onConfirm: (dests: KODestination[], message: string) => Promise<void> | void;
}) {
  const accept = acceptsRequests;
  const [acceptBusy, setAcceptBusy] = useState(false);
  const [dests, setDests] = useState<KODestination[]>(destinations || []);
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");
  const [hosts, setHosts] = useState<KoLiveHost[]>([]);
  const [people, setPeople] = useState<KoPerson[]>([]);
  const [followedPeople, setFollowedPeople] = useState<KoPerson[]>([]);
  const [searchBusy, setSearchBusy] = useState(false);
  const [searchFailed, setSearchFailed] = useState(false);
  const [followedFailed, setFollowedFailed] = useState(false);
  const [hostsFailed, setHostsFailed] = useState(false);
  const [followed, setFollowed] = useState<Set<string>>(new Set());
  const [pendingTo, setPendingTo] = useState<Set<string>>(new Set());
  const [requesting, setRequesting] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Only when the panel opens: the show record refreshes constantly during a live, and following it wiped the host's picks.
  useEffect(() => { if (open) { setDests(destinations || []); setSearch(""); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  async function changeAccept(on: boolean) {
    if (acceptBusy) return;
    setAcceptBusy(true);
    try {
      await onAcceptChange(on);
      toast.success(on ? "Saved. Members can now send you KickOut requests." : "Saved. KickOut requests are off.");
    } catch {
      toast.error("Your choice could not be saved. Please try again.");
    } finally {
      setAcceptBusy(false);
    }
  }

  // Shows that are live right now, refreshed while the panel is open.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const load = () => loadKoLiveHosts()
      .then((list) => { if (!cancelled) { setHosts(list); setHostsFailed(false); } })
      .catch(() => { if (!cancelled) setHostsFailed(true); });
    void load();
    const timer = setInterval(load, 15000);
    void loadFollowedSellerIds(hostSellerId).then(async (ids) => { if (!cancelled) setFollowed(ids); const list = await loadKoFollowedPeople(ids); if (!cancelled) { setFollowedPeople(list); setFollowedFailed(false); } }).catch(() => { if (!cancelled) setFollowedFailed(true); });
    void loadMyPendingKoRequests(hostSellerId).then((ids) => { if (!cancelled) setPendingTo(ids); }).catch(() => {});
    return () => { cancelled = true; clearInterval(timer); };
  }, [open, hostSellerId, streamId]);

  useEffect(() => {
    setPeople([]); setSearchFailed(false);
    if (!open || search.trim().replace(/^@+/, "").length < 2) { setSearchBusy(false); return; }
    let cancelled = false;
    setSearchBusy(true);
    const timer = setTimeout(() => {
      void searchKoPeople(search).then((list) => { if (!cancelled) setPeople(list); })
        .catch(() => { if (!cancelled) setSearchFailed(true); })
        .finally(() => { if (!cancelled) setSearchBusy(false); });
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [open, search]);
  const chosen = useMemo(() => new Set(dests.map((d) => d.seller_id)), [dests]);
  const suggestions = useMemo(() => suggestedKoCreators(
    koCreators(followedPeople, rankKoSuggestions(hosts, { mySellerId: hostSellerId, followed, category, chosen: new Set() }), hostSellerId), followed, chosen),
    [hosts, followedPeople, hostSellerId, followed, category, chosen]);
  const results = useMemo(() => koCreators(people, search.trim() ? searchKoHosts(hosts, search, hostSellerId) : [], hostSellerId).filter((h) => !chosen.has(h.seller_id)),
    [hosts, people, search, hostSellerId, chosen]);
  const acceptingHosts = useMemo(
    () => searchKoHosts(hosts, "", hostSellerId).filter((h) => h.accepts_requests).sort((a, b) => b.viewers - a.viewers),
    [hosts, hostSellerId],
  );

  async function requestViewers(h: KoLiveHost) {
    if (requesting) return;
    setRequesting(h.stream_id);
    const result = await sendKoRequest({
      fromStreamId: streamId, fromSellerId: hostSellerId, fromUsername: hostUsername, fromAvatarUrl: hostAvatarUrl,
      toStreamId: h.stream_id, toSellerId: h.seller_id,
    });
    setRequesting(null);
    if (!result.ok) { toast.error(result.message); return; }
    setPendingTo((cur) => new Set(cur).add(h.stream_id));
    toast.success(result.already ? `You already asked @${h.username}` : `Request sent to @${h.username}`);
  }

  // Keep offline selections. A live show refresh may upgrade a selected creator.
  useEffect(() => {
    if (!open) return;
    setDests((cur) => cur.map((d) => {
      const h = hosts.find((h) => h.seller_id === d.seller_id && !h.is_private);
      return { ...d, stream_id: h?.stream_id ?? null };
    }));
  }, [open, hosts]);

  const visibleRequests = useMemo(() => requests.slice(0, 3), [requests]);

  function addDest(d: KODestination) {
    setDests((cur) => {
      if (cur.length >= MAX_DESTS) { toast.error("Max 3 destinations"); return cur; }
      if (cur.some((x) => x.seller_id === d.seller_id)) return cur;
      return [...cur, d];
    });
  }

  function removeDest(id: string) {
    setDests((cur) => cur.filter((d) => d.seller_id !== id));
  }

  async function acceptRequest(req: KoIncomingRequest) {
    if (dests.length >= MAX_DESTS) return toast.error("Max 3 destinations");
    try {
      const result = await answerKoRequest(req.id, true);
      if (!result.from_stream_id) return;
      addDest({ stream_id: result.from_stream_id, seller_id: req.from_seller_id, username: req.from_username, avatar_url: req.from_avatar_url });
      toast.success("Destination added. KickOut has not started yet.");
    } catch (e) { toast.error(e instanceof Error ? e.message : "The request could not be accepted"); }
  }

  async function declineRequest(req: KoIncomingRequest) {
    try { await answerKoRequest(req.id, false); toast.success("Request declined"); }
    catch (e) { toast.error(e instanceof Error ? e.message : "The request could not be declined"); }
  }

  async function confirmKickout() {
    if (dests.length === 0) return toast.error("Pick at least 1 destination");
    setSubmitting(true);
    try {
      await onConfirm(dests, message.trim().slice(0, MAX_MSG));
    } finally {
      setSubmitting(false);
    }
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/80 p-3 backdrop-blur-sm sm:items-center" onClick={onClose}>
      <div role="dialog" aria-label="KickOut destinations" aria-modal="true" onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl border border-purple-500/30 bg-gradient-to-b from-zinc-950 to-black p-4 shadow-[0_0_60px_-10px_rgba(168,85,247,0.5)]">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="rounded-lg bg-gradient-to-br from-purple-500 to-blue-500 p-1.5 shadow-[0_0_20px_rgba(168,85,247,0.6)]">
              <Zap className="h-4 w-4 text-white" />
            </div>
            <div>
              <p className="text-base font-extrabold tracking-tight text-white">K.O.</p>
              <p className="text-[10px] text-zinc-400">Send your viewers off to other live shows</p>
            </div>
          </div>
          <button aria-label="Close KickOut" onClick={onClose} className="rounded-full p-1.5 text-zinc-400 hover:bg-white/5 hover:text-white"><X className="h-4 w-4" /></button>
        </div>

<p className="mb-3 text-xs leading-relaxed text-zinc-300">{KO_HOST_DESCRIPTION}</p>

        {/* Toggle */}
        <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-white/5 bg-white/[0.03] px-3 py-2.5">
          <div className="min-w-0">
            <p className="text-xs font-bold text-white">Accept KickOut Requests</p>
            <p className="text-[10px] text-zinc-400">Any member can ask, live or not and watching or not. You can also pick a creator not live yet to send viewers to their public profile. Saved for your next shows.</p>
          </div>
          <input type="checkbox" role="switch" aria-label="Accept KickOut Requests" data-testid="ko-accept" checked={accept} disabled={acceptBusy}
            onChange={(e) => { void changeAccept(e.target.checked); }} className="peer sr-only" />
          <span className={`relative h-5 w-9 shrink-0 rounded-full bg-zinc-700 transition-colors peer-checked:bg-linear-to-r peer-checked:from-purple-500 peer-checked:to-blue-500 peer-focus-visible:ring-2 peer-focus-visible:ring-purple-300 ${acceptBusy ? "opacity-60" : ""}`}>
            <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${accept ? "left-[18px]" : "left-0.5"}`} />
          </span>
        </label>

        {/* Requests */}
        {accept && (
          <div className="mt-3">
            <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wide text-zinc-400">Incoming requests</p>
            {visibleRequests.length === 0 ? (
              <p className="rounded-lg bg-white/[0.02] px-3 py-2 text-[11px] text-zinc-500">No requests yet — they'll appear here in real time.</p>
            ) : (
              <div className="space-y-1.5">
                {visibleRequests.map((r) => {
                  const requester = hosts.find((h) => h.seller_id === r.from_seller_id && !h.is_private);
                  return <div key={r.id} className="flex items-center gap-2 rounded-xl border border-white/5 bg-white/[0.03] p-2">
                    <div className="h-9 w-9 flex-shrink-0 overflow-hidden rounded-full bg-zinc-800">
                      {r.from_avatar_url ? <StorageImage src={r.from_avatar_url} alt="" className="h-full w-full object-cover" /> : <div className="flex h-full w-full items-center justify-center text-[11px] font-bold text-zinc-400">{r.from_username[0]?.toUpperCase()}</div>}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1">
                        <p className="truncate text-xs font-bold text-white">@{r.from_username}</p>
                        <span className="rounded-full bg-white/10 px-1.5 text-[9px] font-bold text-zinc-300">{requester ? "LIVE" : "Not live yet"}</span>
                      </div>
                      <p className="flex items-center gap-1 text-[10px] text-zinc-400"><Users className="h-2.5 w-2.5" />{requester ? `${requester.viewers} viewers · rechecked when accepted` : "Request stays pending until they go live"}</p>
                    </div>
                    <button type="button" aria-label={`Accept request from @${r.from_username}`} onClick={() => acceptRequest(r)} className="rounded-full bg-green-500/20 p-1.5 text-green-400 hover:bg-green-500/30"><Check className="h-3.5 w-3.5" /></button>
                    <button type="button" aria-label={`Decline request from @${r.from_username}`} onClick={() => declineRequest(r)} className="rounded-full bg-white/5 p-1.5 text-zinc-400 hover:bg-red-500/20 hover:text-red-400"><XIcon className="h-3.5 w-3.5" /></button>
                  </div>;
                })}
              </div>
            )}
          </div>
        )}

        {/* Selected destinations */}
        <div className="mt-3">
          <div className="mb-1.5 flex items-center justify-between">
            <p className="text-[10px] font-bold uppercase tracking-wide text-zinc-400">Destinations</p>
            <p className="text-[10px] text-zinc-500">{dests.length}/{MAX_DESTS}</p>
          </div>
          {dests.length === 0 ? (
            <p className="rounded-lg bg-white/[0.02] px-3 py-2 text-[11px] text-zinc-500">Pick up to 3 creators. Not live yet? Viewers visit their public profile.</p>
          ) : (
            <div className="space-y-1.5">
              {dests.map((d) => (
                <div key={d.seller_id} className="flex items-center gap-2 rounded-xl border border-purple-500/20 bg-gradient-to-r from-purple-500/10 to-blue-500/10 p-2">
                  <div className="h-8 w-8 flex-shrink-0 overflow-hidden rounded-full bg-zinc-800">
                    {d.avatar_url ? <StorageImage src={d.avatar_url} alt="" className="h-full w-full object-cover" /> : <div className="flex h-full w-full items-center justify-center text-[10px] font-bold text-zinc-400">{d.username[0]?.toUpperCase()}</div>}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-bold text-white">@{d.username}</p>
                    <span className="inline-flex items-center gap-0.5 rounded-full bg-red-500/20 px-1.5 py-0 text-[8px] font-bold text-red-400"><span className="h-1 w-1 rounded-full bg-red-400" />{d.stream_id ? "LIVE" : "Not live yet"}</span>
                  </div>
                  <button onClick={() => removeDest(d.seller_id)} className="rounded-full p-1.5 text-zinc-400 hover:bg-red-500/20 hover:text-red-400"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Suggested destinations */}
        {dests.length < MAX_DESTS && !search.trim() && (
          <div className="mt-3" data-testid="ko-suggestions">
            <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wide text-zinc-400">Suggested destinations</p>
            {suggestions.length === 0 ? (
              <p className="rounded-lg bg-white/[0.02] px-3 py-2 text-[11px] text-zinc-500">
                {hostsFailed ? "Live shows could not be loaded. They will be tried again shortly." : followedFailed ? "Followed-creator suggestions await the approved update or could not load. You can still search by username." : "Follow creators to see them here, even before they go live."}
              </p>
            ) : (
              <div className="space-y-1 rounded-xl border border-white/5 bg-black/40 p-1">
                {suggestions.map((h) => (
                  <HostRow key={h.seller_id} h={h} note={followed.has(h.seller_id) ? "You follow" : "Live now"} action={
                    <button type="button" onClick={() => addDest({ stream_id: h.stream_id, seller_id: h.seller_id, username: h.username, avatar_url: h.avatar_url, creator_handoff: !h.stream_id })}
                      aria-label={`Add @${h.username} as a destination`}
                      className="flex min-h-9 items-center gap-1 rounded-full bg-purple-500/20 px-3 text-[11px] font-bold text-purple-200 hover:bg-purple-500/30">
                      <Plus className="h-3.5 w-3.5" /> Add
                    </button>
                  } />
                ))}
              </div>
            )}
          </div>
        )}

        {/* Search */}
        {dests.length < MAX_DESTS && (
          <div className="mt-3">
            <div className="flex items-center gap-2 rounded-xl border border-white/5 bg-white/[0.03] px-3 py-2">
              <Search className="h-3.5 w-3.5 text-zinc-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search creators by username or live show..."
                aria-label="Search creators"
                className="flex-1 bg-transparent text-xs text-white outline-hidden placeholder:text-zinc-500"
              />
            </div>
            {search.trim() !== "" && (
              results.length === 0 ? (
                <p className="mt-1.5 rounded-lg bg-white/[0.02] px-3 py-2 text-[11px] text-zinc-500">{searchBusy ? "Searching creators…" : searchFailed ? "Creator search could not be loaded. Please try again." : search.trim().replace(/^@+/, "").length < 2 ? "Type at least 2 characters." : "No creator or live show matches that search."}</p>
              ) : (
                <div className="mt-1.5 max-h-52 space-y-1 overflow-y-auto rounded-xl border border-white/5 bg-black/40 p-1">
                  {results.map((h) => (
                    <HostRow key={h.seller_id} h={h} action={
                      <button type="button" onClick={() => addDest({ stream_id: h.stream_id, seller_id: h.seller_id, username: h.username, avatar_url: h.avatar_url, creator_handoff: !h.stream_id })}
                        aria-label={`Add @${h.username} as a destination`}
                        className="flex min-h-9 items-center gap-1 rounded-full bg-purple-500/20 px-3 text-[11px] font-bold text-purple-200 hover:bg-purple-500/30">
                        <Plus className="h-3.5 w-3.5" /> Add
                      </button>
                    } />
                  ))}
                </div>
              )
            )}
          </div>
        )}

        {/* Ask other hosts for their viewers */}
        <div className="mt-3" data-testid="ko-ask">
          <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wide text-zinc-400">Ask a host for their viewers</p>
          {acceptingHosts.length === 0 ? (
            <p className="rounded-lg bg-white/[0.02] px-3 py-2 text-[11px] text-zinc-500">No live host is taking KickOut requests right now.</p>
          ) : (
            <div className="max-h-52 space-y-1 overflow-y-auto rounded-xl border border-white/5 bg-black/40 p-1">
              {acceptingHosts.map((h) => {
                const state = koRequestState({ memberId: hostSellerId, target: h, pendingTo });
                return (
                  <HostRow key={h.seller_id} h={h} action={
                    <button type="button" disabled={state !== "can_request" || requesting === h.stream_id} onClick={() => { void requestViewers(h); }}
                      aria-label={state === "sent" ? `Request sent to @${h.username}` : `Ask @${h.username} for their viewers`}
                      className="flex min-h-9 items-center gap-1 rounded-full bg-blue-500/20 px-3 text-[11px] font-bold text-blue-200 hover:bg-blue-500/30 disabled:opacity-60">
                      {state === "sent" ? <><Check className="h-3.5 w-3.5" /> Sent</> : <><Send className="h-3.5 w-3.5" /> Request</>}
                    </button>
                  } />
                );
              })}
            </div>
          )}
        </div>

        {/* Message */}
        <div className="mt-3">
          <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wide text-zinc-400">Goodbye message</p>
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value.slice(0, MAX_MSG))}
            placeholder="Send your viewers off with a message..."
            rows={2}
            className="w-full resize-none rounded-xl border border-white/5 bg-white/[0.03] px-3 py-2 text-xs text-white outline-none placeholder:text-zinc-500"
          />
          <p className="text-right text-[10px] text-zinc-500">{message.length}/{MAX_MSG}</p>
        </div>

        {/* Submit */}
        <button
          onClick={confirmKickout}
          disabled={submitting || dests.length === 0}
          className="relative mt-3 w-full overflow-hidden rounded-xl bg-gradient-to-r from-purple-600 via-fuchsia-600 to-blue-600 py-3.5 text-sm font-extrabold uppercase tracking-wider text-white shadow-[0_0_30px_rgba(168,85,247,0.55)] transition-transform active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
        >
          <span className="relative z-10 flex items-center justify-center gap-2"><Zap className="h-4 w-4" /> KICK OUT</span>
        </button>
        <p className="mt-1.5 text-center text-[10px] text-zinc-500">Your stream ends automatically after viewers transfer.</p>
      </div>
    </div>
  );
}

function HostRow({ h, note, action }: { h: KoCreator; note?: string; action: ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-lg px-2 py-1.5">
      <div className="flex min-w-0 items-center gap-2">
        <div className="h-8 w-8 shrink-0 overflow-hidden rounded-full bg-zinc-800">
          {h.avatar_url ? <StorageImage src={h.avatar_url} alt="" className="h-full w-full object-cover" /> : <div className="flex h-full w-full items-center justify-center text-[10px] font-bold text-zinc-400">{h.username[0]?.toUpperCase()}</div>}
        </div>
        <div className="min-w-0">
          <p className="truncate text-xs font-bold text-white">@{h.username}</p>
          <p className="truncate text-[10px] text-zinc-400">{note ? `${note} · ` : ""}{h.title || "Public profile"}</p>
          <p className="flex items-center gap-1.5 text-[10px] text-zinc-400">
            <span className="flex items-center gap-0.5 rounded-full bg-red-500/20 px-1.5 text-[8px] font-bold text-red-400"><Radio className="h-2 w-2" />{h.stream_id ? "LIVE" : "Not live yet"}</span>
            {h.stream_id && <span className="flex items-center gap-0.5"><Users className="h-2.5 w-2.5" />{h.viewers}</span>}
          </p>
        </div>
      </div>
      {action}
    </div>
  );
}
