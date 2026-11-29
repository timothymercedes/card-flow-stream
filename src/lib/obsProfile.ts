export function obsProfileFiles(rtmpsUrl: string, streamKey: string, profileName: string) {
  const invalid = () => new Error('Connect OBS first — valid private credentials are required.');
  let server: URL;
  try { server = new URL(rtmpsUrl); } catch { throw invalid(); }
  if (server.protocol !== 'rtmps:' || !server.hostname || server.username || server.password ||
      !streamKey.trim() || /[\r\n\u0000-\u001f]/.test(streamKey + rtmpsUrl) ||
      !/^[A-Za-z0-9 _-]{1,100}$/.test(profileName)) throw invalid();
  const ini = [
    '[General]', `Name=${profileName}`, '', '[Stream1]', 'IgnoreRecommended=true',
    'EnableMultitrackVideo=false', 'MultitrackVideoConfigOverrideEnabled=false', 'MultitrackVideoConfigOverride=',
    'MultitrackVideoMaximumAggregateBitrateAuto=true', 'MultitrackVideoMaximumVideoTracksAuto=true',
    'MultitrackVideoStreamDumpEnabled=false', '', '[Output]', 'Mode=Simple', '',
    '[SimpleOutput]', 'VBitrate=4000', 'ABitrate=160', 'StreamEncoder=x264', 'RecEncoder=x264',
    'Preset=veryfast', '', '[Video]', 'BaseCX=1280', 'BaseCY=720', 'OutputCX=1280', 'OutputCY=720',
    'FPSCommon=30', '',
  ].join('\n');
  const service = JSON.stringify({ settings: { bwtest: false, key: streamKey, server: rtmpsUrl, use_auth: false }, type: 'rtmp_custom' }, null, 2);
  const readme = [
    'PullBidLive OBS profile', '', 'Extract this ZIP first.',
    'In OBS, use Profile > Import and select the extracted folder that directly contains basic.ini and service.json.',
    'Then switch to the new PullBidLive-OBS profile and click Start Streaming.', '',
    'Keep service.json private: it contains your stream key.',
    "If OBS still says 'No config URL available', uninstall/disable the Streamlabs OBS plugin and restart OBS.",
  ].join('\n');
  return { 'basic.ini': ini, 'service.json': service, 'README.txt': readme };
}

export function makeStoredZip(files: Record<string, string>) {
  const encoder = new TextEncoder(), localParts: Uint8Array[] = [], centralParts: Uint8Array[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const nameBytes = encoder.encode(name), data = encoder.encode(content), crc = crc32(data);
    const local = new Uint8Array(30 + nameBytes.length), lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(8, 0, true);
    lv.setUint32(14, crc, true); lv.setUint32(18, data.length, true); lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true); local.set(nameBytes, 30); localParts.push(local, data);
    const central = new Uint8Array(46 + nameBytes.length), cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(10, 0, true);
    cv.setUint32(16, crc, true); cv.setUint32(20, data.length, true); cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true); cv.setUint32(42, offset, true); central.set(nameBytes, 46);
    centralParts.push(central); offset += local.length + data.length;
  }
  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0), end = new Uint8Array(22), ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, centralParts.length, true); ev.setUint16(10, centralParts.length, true);
  ev.setUint32(12, centralSize, true); ev.setUint32(16, offset, true);
  const out = new Uint8Array(offset + centralSize + end.length); let pos = 0;
  for (const part of [...localParts, ...centralParts, end]) { out.set(part, pos); pos += part.length; }
  return out.buffer.slice(0);
}

export function buildObsProfileZip(rtmpsUrl: string, streamKey: string, profileName: string) {
  return makeStoredZip(obsProfileFiles(rtmpsUrl, streamKey, profileName));
}

export function buildOwnerObsProfileZip(viewerId: string | null | undefined, profile: {
  user_id: string; cf_rtmps_url: string | null; cf_stream_key: string | null;
}, name: string) {
  if (!viewerId || viewerId !== profile.user_id || !profile.cf_rtmps_url || !profile.cf_stream_key) {
    throw new Error('Your private OBS profile could not be verified.');
  }
  return buildObsProfileZip(profile.cf_rtmps_url, profile.cf_stream_key, name);
}

export function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of bytes) { crc ^= byte; for (let i = 0; i < 8; i += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1)); }
  return (crc ^ 0xffffffff) >>> 0;
}
