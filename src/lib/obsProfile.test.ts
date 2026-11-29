import { describe, expect, it } from 'vitest';
import { buildObsProfileZip, buildOwnerObsProfileZip, crc32, obsProfileFiles } from './obsProfile';

function entries(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer), view = new DataView(buffer), decoder = new TextDecoder(), result: Record<string, string> = {};
  let offset = 0;
  while (offset + 30 <= bytes.length && view.getUint32(offset, true) === 0x04034b50) {
    const nameLength = view.getUint16(offset + 26, true), extraLength = view.getUint16(offset + 28, true), size = view.getUint32(offset + 18, true);
    const name = decoder.decode(bytes.slice(offset + 30, offset + 30 + nameLength));
    const data = bytes.slice(offset + 30 + nameLength + extraLength, offset + 30 + nameLength + extraLength + size);
    expect(view.getUint32(offset + 14, true)).toBe(crc32(data));
    result[name] = decoder.decode(data);
    offset += 30 + nameLength + extraLength + size;
  }
  expect(view.getUint32(offset + (() => { let central = offset; while (view.getUint32(central, true) === 0x02014b50) central += 46 + view.getUint16(central + 28, true) + view.getUint16(central + 30, true) + view.getUint16(central + 32, true); return central - offset; })(), true)).toBe(0x06054b50);
  return result;
}

describe('OBS profile ZIP', () => {
  it('contains valid root basic.ini, service.json and README with correct custom RTMPS settings', () => {
    const files = entries(buildObsProfileZip('rtmps://live.cloudflare.com:443/live/', 'fixture-key', 'PullBidLive-OBS-test'));
    expect(Object.keys(files).sort()).toEqual(['README.txt', 'basic.ini', 'service.json']);
    expect(files['basic.ini']?.includes('Name=PullBidLive-OBS-test')).toBe(true);
    expect(files['basic.ini']?.includes('StreamEncoder=x264')).toBe(true);
    expect(files['basic.ini']?.includes('FPSCommon=30')).toBe(true);
    const serviceText = files['service.json'];
    if (!serviceText) throw new Error('missing archive service entry');
    const service = JSON.parse(serviceText);
    expect(service.type).toBe('rtmp_custom');
    expect(service.settings.bwtest).toBe(false);
    expect(service.settings.use_auth).toBe(false);
    expect(service.settings.key === 'fixture-key').toBe(true);
    expect(service.settings.server === 'rtmps://live.cloudflare.com:443/live/').toBe(true);
    expect(files['README.txt']?.includes('Profile > Import')).toBe(true);
    expect(files['README.txt']?.includes('contains your stream key')).toBe(true);
    expect(files['README.txt']?.includes('fixture-key')).toBe(false);
    expect(files['basic.ini']?.includes('fixture-key')).toBe(false);
    expect(Object.values(files).some(text => text.includes('whip'))).toBe(false);
  });
  it('rejects missing credentials before creating an archive', () => {
    expect(() => buildObsProfileZip('', 'key', 'name')).toThrow('Connect OBS first');
    expect(() => buildObsProfileZip('rtmps://live.cloudflare.com:443/live/', '', 'name')).toThrow('Connect OBS first');
    expect(() => obsProfileFiles('rtmp://live.cloudflare.com:1935/live/', 'key', 'name')).toThrow();
  });
  it.each([null, 'other', 'admin'])('does not export another owner profile for %s', viewer => {
    expect(() => buildOwnerObsProfileZip(viewer, { user_id: 'owner', cf_rtmps_url: 'rtmps://fixture.invalid/live/', cf_stream_key: 'fixture-private' }, 'OBS')).toThrow('could not be verified');
  });
  it('exports only the matching owner and never puts secrets in filenames', () => {
    const files = entries(buildOwnerObsProfileZip('owner', { user_id: 'owner', cf_rtmps_url: 'rtmps://fixture.invalid/live/', cf_stream_key: 'fixture-private' }, 'OBS'));
    expect(Object.keys(files).sort()).toEqual(['README.txt', 'basic.ini', 'service.json']);
    expect(Object.keys(files).some(name => name.includes('fixture-private'))).toBe(false);
  });
  it.each(['../profile', 'profile\n[Injected]', 'profile/secret'])('rejects path or INI injection in export names', name => {
    expect(() => buildObsProfileZip('rtmps://fixture.invalid/live/', 'fixture-private', name)).toThrow('valid private credentials');
  });
  it('rejects credential-bearing server URLs and control characters without echoing them', () => {
    const error = (() => { try { buildObsProfileZip('rtmps://user:fixture-private@fixture.invalid/live/', 'fixture-private', 'OBS'); } catch (value) { return value as Error; } })();
    expect(error?.message.includes('fixture-private')).toBe(false);
    expect(() => buildObsProfileZip('rtmps://fixture.invalid/live/', 'fixture\nprivate', 'OBS')).toThrow('valid private credentials');
  });
  it('reconciles central-directory counts, offsets and sizes for all three files', () => {
    const zip = buildObsProfileZip('rtmps://fixture.invalid/live/', 'fixture-private', 'OBS');
    const view = new DataView(zip), end = zip.byteLength - 22;
    expect(view.getUint32(end, true)).toBe(0x06054b50);
    expect(view.getUint16(end + 8, true)).toBe(3);
    expect(view.getUint16(end + 10, true)).toBe(3);
    const start = view.getUint32(end + 16, true);
    expect(start + view.getUint32(end + 12, true)).toBe(end);
    let central = start;
    for (let index = 0; index < 3; index += 1) {
      expect(view.getUint32(central, true)).toBe(0x02014b50);
      const local = view.getUint32(central + 42, true);
      expect(view.getUint32(local, true)).toBe(0x04034b50);
      expect(view.getUint32(central + 16, true)).toBe(view.getUint32(local + 14, true));
      expect(view.getUint32(central + 20, true)).toBe(view.getUint32(local + 18, true));
      central += 46 + view.getUint16(central + 28, true) + view.getUint16(central + 30, true) + view.getUint16(central + 32, true);
    }
    expect(central).toBe(end);
  });
});
