import { z } from 'zod';
import { redactionRegion } from './smartScan';
export const packagePhotoInput = z.object({
  evidenceId: z.string().uuid(), original: z.string().startsWith('data:image/jpeg;base64,').max(6_000_000),
  stamped: z.string().startsWith('data:image/jpeg;base64,').max(6_000_000),
  regions: z.array(redactionRegion).min(1).max(8), privacyConfirmed: z.literal(true),
}).strict();
export type PackagePhotoInput = z.infer<typeof packagePhotoInput>;
export function packagePhotoRegionsValid(regions: {x:number;y:number;width:number;height:number}[]) {
  return regions.length > 0 && regions.length <= 8 && regions.every(r => Number.isFinite(r.x+r.y+r.width+r.height) && r.x >= 0 && r.y >= 0 && r.width > 0 && r.height > 0 && r.x+r.width <= 1 && r.y+r.height <= 1);
}
/** Solid masks are applied by the server too, not just painted over the browser preview. */
export function maskPackagePixels(data: Uint8Array, width: number, height: number, regions: PackagePhotoInput['regions']) {
  if (!packagePhotoRegionsValid(regions) || data.length !== width*height*4) throw new Error('Invalid privacy regions');
  for (const r of regions) {
    const x0 = Math.floor(r.x*width), y0 = Math.floor(r.y*height);
    const x1 = Math.min(width, Math.ceil((r.x+r.width)*width)), y1 = Math.min(height, Math.ceil((r.y+r.height)*height));
    for (let y=y0;y<y1;y++) for (let x=x0;x<x1;x++) { const i=(y*width+x)*4; data[i]=12; data[i+1]=12; data[i+2]=12; data[i+3]=255; }
  }
  return data;
}
