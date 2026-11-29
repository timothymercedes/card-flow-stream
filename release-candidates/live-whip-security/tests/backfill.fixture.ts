/** REVIEW-ONLY model. No DB/network code; this does NOT execute or validate PostgreSQL. */
export type StreamFixture = { id: string; seller: string | null; whip: string | null; hls: string; active?: boolean };
export type CredentialFixture = { stream: string; whip: string | null };
export function backfillFixture(streams: StreamFixture[], credentials: CredentialFixture[], owners: string[]) {
  const sources = streams.filter(s => s.whip !== null);
  if (sources.length !== 61) throw new Error('count');
  if (new Set(streams.map(s => s.id)).size !== streams.length || new Set(credentials.map(c => c.stream)).size !== credentials.length) throw new Error('ambiguous');
  for (const s of sources) {
    if (!s.seller || owners.filter(owner => owner === s.seller).length !== 1) throw new Error('ownership');
    if (sources.some(other => other.whip === s.whip && other.seller !== s.seller)) throw new Error('conflicting owners');
    const c = credentials.find(c => c.stream === s.id);
    if (c?.whip !== null && c?.whip !== undefined && c.whip !== s.whip) throw new Error('conflict');
  }
  const result = credentials.map(c => ({ ...c }));
  for (const s of sources) {
    const c = result.find(c => c.stream === s.id);
    if (c) { if (c.whip === null) c.whip = s.whip; }
    else result.push({ stream: s.id, whip: s.whip });
  }
  if (sources.filter(s => result.some(c => c.stream === s.id && c.whip === s.whip)).length !== 61) throw new Error('reconciliation');
  return result;
}
export function retireFixture(streams: StreamFixture[], credentials: CredentialFixture[], phaseA: boolean, attested: boolean) {
  if (!phaseA || !attested) throw new Error('order');
  if (streams.some(s => s.active)) throw new Error('active');
  backfillFixture(streams, credentials, ['seller']);
  if (streams.filter(s => s.whip !== null && credentials.some(c => c.stream === s.id && c.whip === s.whip)).length !== 61) throw new Error('preservation');
  return streams.map(({ whip: _removed, ...publicRow }) => publicRow);
}
