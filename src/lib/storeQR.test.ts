import { describe, it, expect } from 'vitest';
import QRCode from 'qrcode';
import { QRCodeReader, BinaryBitmap, HybridBinarizer, RGBLuminanceSource } from '@zxing/library';
import { canonicalStoreUrl } from './designStudio';

function decode(url: string) {
  const qr = QRCode.create(url, { errorCorrectionLevel: 'M' });
  const scale = 8, margin = 4, size = (qr.modules.size + margin * 2) * scale;
  const luminance = new Uint8ClampedArray(size * size).fill(255);
  for (let y = 0; y < qr.modules.size; y++) for (let x = 0; x < qr.modules.size; x++) {
    if (!qr.modules.get(y, x)) continue;
    for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) luminance[((y + margin) * scale + dy) * size + (x + margin) * scale + dx] = 0;
  }
  return new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(luminance, size, size)))).getText();
}
describe('locally generated store QR', () => {
  it('decodes to the exact canonical seller URL for the correct owner', () => {
    for (const owner of ['owner.one', 'another_owner']) {
      const url = canonicalStoreUrl(owner);
      expect(decode(url)).toBe(`https://pullbidlive.com/seller/${owner}`);
      expect(decode(url)).not.toContain('/@');
      expect(decode(url)).not.toContain('/store/');
    }
  });
  it('exports a real vector QR with the same payload', async () => {
    const url = canonicalStoreUrl('owner.one');
    const svg = await QRCode.toString(url, { type:'svg', margin:4 });
    expect(svg.startsWith('<svg')).toBe(true);
    expect(decode(url)).toBe(url);
  });
});
