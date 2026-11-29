import { describe, expect, it } from 'vitest';
import { buildObsProfileZip, crc32, obsProfileFiles } from './obsProfile';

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
    expect(files['basic.ini']).toContain('Name=PullBidLive-OBS-test');
    expect(files['basic.ini']).toContain('StreamEncoder=x264');
    expect(files['basic.ini']).toContain('FPSCommon=30');
    const service = JSON.parse(files['service.json']!);
    expect(service).toEqual({ settings: { bwtest: false, key: 'fixture-key', server: 'rtmps://live.cloudflare.com:443/live/', use_auth: false }, type: 'rtmp_custom' });
    expect(files['README.txt']).toContain('Profile > Import');
    expect(files['README.txt']).toContain('contains your stream key');
    expect(files['README.txt']).not.toContain('fixture-key');
  });
  it('rejects missing credentials before creating an archive', () => {
    expect(() => buildObsProfileZip('', 'key', 'name')).toThrow('Connect OBS first');
    expect(() => buildObsProfileZip('rtmps://live.cloudflare.com:443/live/', '', 'name')).toThrow('Connect OBS first');
    expect(() => obsProfileFiles('rtmp://live.cloudflare.com:1935/live/', 'key', 'name')).toThrow();
  });
});
