import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { backfillFixture, retireFixture, type CredentialFixture, type StreamFixture } from './backfill.fixture';
const streams = (): StreamFixture[] => Array.from({ length: 61 }, (_, i) => ({ id: `s${i}`, seller: 'seller', whip: `fixture-only-${i}`, hls: `playback-${i}` }));
const credentials = (): CredentialFixture[] => streams().slice(0, 60).map(s => ({ stream: s.id, whip: null }));
const a = readFileSync('release-candidates/live-whip-security/0069A_private_whip_backfill.sql', 'utf8');
const b = readFileSync('release-candidates/live-whip-security/0069B_public_whip_retirement.sql', 'utf8');
describe('WHIP preservation fixture model (not SQL execution)', () => {
  it('preserves exactly 61 sources including the one orphan', () => {
    const source = streams(), before = credentials();
    const result = backfillFixture(source, before, ['seller']);
    expect(before.length).toBe(60);
    expect(result.length).toBe(61);
    expect(source.every(s => result.some(c => c.stream === s.id && c.whip === s.whip))).toBe(true);
    expect(before.every(c => c.whip === null)).toBe(true);
  });
  it('reruns without changing credentials and allows unrelated private-only rows', () => {
    const before = [...credentials(), { stream: 'new-private', whip: 'fixture-new' }];
    const first = backfillFixture(streams(), before, ['seller']);
    const next = backfillFixture(streams(), first, ['seller']);
    expect(JSON.stringify(next) === JSON.stringify(first)).toBe(true);
    expect(next.length).toBe(62);
  });
  it.each([60, 62])('refuses a changed historical count of %i', count => {
    const source = count === 60 ? streams().slice(0, 60) : [...streams(), { ...streams()[0], id: 'extra' } as StreamFixture];
    expect(() => backfillFixture(source, credentials(), ['seller'])).toThrow('count');
  });
  it('refuses conflicting private values without mutating input', () => {
    const before = credentials(); before[0] = { stream: 's0', whip: 'fixture-conflict' };
    const snapshot = JSON.stringify(before);
    expect(() => backfillFixture(streams(), before, ['seller'])).toThrow('conflict');
    expect(JSON.stringify(before) === snapshot).toBe(true);
  });
  it.each([{ owners: [] }, { owners: ['seller', 'seller'] }])('refuses missing or ambiguous canonical owners', ({ owners }) => {
    expect(() => backfillFixture(streams(), credentials(), owners)).toThrow('ownership');
  });
  it('refuses null ownership', () => {
    const source = streams(); source[0] = { ...source[0], seller: null } as StreamFixture;
    expect(() => backfillFixture(source, credentials(), ['seller'])).toThrow('ownership');
  });
  it('refuses the same publishing credential being assigned to different owners', () => {
    const source = streams();
    source[1] = { ...source[1], seller: 'other', whip: source[0]?.whip ?? null } as StreamFixture;
    expect(() => backfillFixture(source, credentials(), ['seller', 'other'])).toThrow('conflicting owners');
  });
  it.each([[false, true], [true, false]])('refuses retirement before phase A or app attestation', (phaseA, attested) => {
    expect(() => retireFixture(streams(), credentials(), phaseA, attested)).toThrow('order');
  });
  it('refuses retirement while a real host session is active', () => {
    const source = streams(); source[0] = { ...source[0], active: true } as StreamFixture;
    expect(() => retireFixture(source, backfillFixture(source, credentials(), ['seller']), true, true)).toThrow('active');
  });
  it('refuses retirement when a historical copy is missing', () => {
    expect(() => retireFixture(streams(), credentials(), true, true)).toThrow('preservation');
  });
  it('removes WHIP from public/realtime-shaped rows without changing public HLS', () => {
    const source = streams(), privateRows = backfillFixture(source, credentials(), ['seller']);
    const retired = retireFixture(source, privateRows, true, true);
    expect(retired.length).toBe(61);
    expect(retired.every((r, i) => !Object.keys(r).includes('whip') && r.hls === source[i]?.hls)).toBe(true);
  });
});
describe('unapplied candidate structural contracts (not SQL execution)', () => {
  it('locks before copying and never clears/drops source in phase A', () => {
    expect(a.indexOf('LOCK TABLE') < a.indexOf('INSERT INTO')).toBe(true);
    expect(/DROP COLUMN|SET cf_whip_url\s*=\s*NULL/i.test(a)).toBe(false);
    expect(a.includes('AND c.cf_whip_url IS NULL')).toBe(true);
    expect(a.includes('conflicting private credential')).toBe(true);
    expect(a.includes('unreviewed credential constraint or trigger')).toBe(true);
  });
  it('enforces restrictive owner checks for reads and write destinations, not admin roles', () => {
    expect((a.match(/AS RESTRICTIVE FOR ALL TO PUBLIC/g) ?? []).length).toBe(2);
    expect(a.includes('WITH CHECK (user_id=auth.uid())')).toBe(true);
    expect(a.includes('DROP POLICY IF EXISTS "Admins read obs profiles"')).toBe(true);
    expect(a.includes('REVOKE SELECT (%s), INSERT (%s), UPDATE (%s), REFERENCES (%s)')).toBe(true);
  });
  it('requires attestation and committed A before any trigger change or column drop', () => {
    expect(b.indexOf('current_setting') < b.indexOf('EXECUTE definition')).toBe(true);
    expect(b.indexOf('requires committed phase A') < b.indexOf('DROP COLUMN')).toBe(true);
    expect(b.includes('actual_body IS DISTINCT FROM expected_body')).toBe(true);
    expect(b.includes('DROP COLUMN cf_whip_url RESTRICT')).toBe(true);
    expect(/\bCASCADE\s*;/i.test(b)).toBe(false);
  });
  it('surgical trigger edit leaves all bid guards and HLS unchanged', () => {
    const source = readFileSync('supabase/migrations/20260524045556_84da132a-c59e-4260-8a6c-ddc460bc589d.sql', 'utf8').split('AS $function$')[1]?.split('$function$;')[0];
    if (!source) throw new Error('missing repository trigger');
    expect(b.includes(source)).toBe(true);
    const edited = source.split('\n').filter(line => !/^\s*NEW\.(cf_whip_url|cf_live_input_id|cf_rtmps_url|cf_stream_key)\s*:=\s*OLD\.\1;\s*$/.test(line)).join('\n');
    expect(edited.includes('cf_whip_url')).toBe(false);
    expect(edited.includes('NEW.cf_playback_hls')).toBe(true);
    expect(edited.includes('New bid must exceed current bid')).toBe(true);
    expect(edited.includes('Cannot change current_bidder_id without raising the bid')).toBe(true);
  });
});
