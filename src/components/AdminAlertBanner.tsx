import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useManagementAttention } from "@/hooks/useManagementAttention";
export function AdminAlertBanner() {
  const { items, total, staff } = useManagementAttention();
  const [sound, setSound] = useState(false);
  const last = useRef<number | null>(null);
  useEffect(() => { try { setSound(localStorage.getItem("admin-alert-sound") === "1"); } catch { /* private browsing */ } }, []);
  useEffect(() => { if (staff && total != null && sound && last.current != null && last.current > 0 && total > last.current) { try { void new Audio("/sounds/admin-alert.mp3").play().catch(() => {}); } catch { /* no audio */ } } last.current = total; }, [staff,total,sound]);
  if (!staff || total === 0 || !items.length) return null;
  return <aside aria-label="Management attention" className="border-b border-primary/30 bg-card px-3 py-2 text-xs">
    <button type="button" className="mr-3 min-h-9 text-muted-foreground" onClick={() => setSound(value => { const next = !value; try { localStorage.setItem("admin-alert-sound", next ? "1" : "0"); } catch { /* private browsing */ } return next; })}>{sound ? "Mute alerts" : "Unmute alerts"}</button>
    <Link to="/admin" className="inline-flex min-h-9 items-center gap-2 font-semibold text-primary">Needs Your Attention <span className="tabular-nums">{total ?? '—'}</span> · View Now</Link>
  </aside>;
}
