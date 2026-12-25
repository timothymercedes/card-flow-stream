/** Retry-safe official-end settlement. Transport disconnect handlers never invoke this. */
export async function reconcileEndedShow(streamId: string, mode: string | null) {
  if (mode === 'show_off') return;
  try { const smart = await import('./liveSmartCheckout.server'); if (await smart.smartCheckoutOn()) await smart.settleShow(streamId); }
  catch (e) { console.error('Show-end held payments need reconciliation', e); }
  try {
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { expireUnpaidWins } = await import('./unpaidWinExpiry.server');
    const { unpaidWinProcessorCheck } = await import('./unpaidWinProviderCheck.server');
    await expireUnpaidWins(supabaseAdmin, { streamId, close: unpaidWinProcessorCheck() });
  } catch (e) { console.error('Show-end unpaid wins need reconciliation', e); }
}
