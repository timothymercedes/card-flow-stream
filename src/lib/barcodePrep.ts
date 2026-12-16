/**
 * Camera-frame preparation for 1D shipping barcodes. ZXing's row reader picks one black/white threshold per row
 * from the whole row, so a dark or grey surface beside a white label shifts it and thin bars/spaces are misread
 * (checksum failures on real USPS labels). Thresholding each pixel against its local horizontal mean removes that.
 */
export function toGray(rgba: Uint8ClampedArray, width: number, height: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height);
  for (let i = 0, p = 0; p < out.length; i += 4, p++) out[p] = (rgba[i]! * 77 + rgba[i + 1]! * 150 + rgba[i + 2]! * 29) >> 8;
  return out;
}

/** margin "soft" keeps blurred thin spaces; "strict" ignores sensor noise in dim light. The scanner alternates both. */
export function localThreshold(gray: Uint8ClampedArray, width: number, height: number, margin: "soft" | "strict" = "soft", window = Math.max(24, Math.round(width / 28))): Uint8ClampedArray {
  const out = new Uint8ClampedArray(gray.length);
  const half = window >> 1;
  const prefix = new Float64Array(width + 1);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    // average three neighbouring rows to cut sensor noise without blurring across bars
    for (let x = 0; x < width; x++) {
      const a = gray[row + x]!, b = gray[(y > 0 ? row - width : row) + x]!, c = gray[(y < height - 1 ? row + width : row) + x]!;
      prefix[x + 1] = prefix[x]! + (a * 2 + b + c) / 4;
    }
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - half), x1 = Math.min(width, x + half + 1);
      const mean = (prefix[x1]! - prefix[x0]!) / (x1 - x0);
      const v = (prefix[x + 1]! - prefix[x]!);
      out[row + x] = v < mean - (margin === "soft" ? 4 : Math.max(6, mean * 0.1)) ? 0 : 255;
    }
  }
  return out;
}

/** Rotate a grey frame 90° so a barcode held sideways is read along its bars' normal direction. */
export function rotate90(gray: Uint8ClampedArray, width: number, height: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(gray.length);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) out[x * height + (height - 1 - y)] = gray[y * width + x]!;
  return out;
}

/**
 * Unsharp mask along each row (across the bars): restores edges softened by slight defocus or hand shake, which
 * phone cameras produce close to their minimum focus distance.
 */
export function sharpenRows(gray: Uint8ClampedArray, width: number, height: number, radius: number, amount: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(gray.length);
  const prefix = new Float64Array(width + 1);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) prefix[x + 1] = prefix[x]! + gray[row + x]!;
    for (let x = 0; x < width; x++) {
      const a = Math.max(0, x - radius), b = Math.min(width, x + radius + 1);
      const v = gray[row + x]!;
      out[row + x] = v + amount * (v - (prefix[b]! - prefix[a]!) / (b - a));
    }
  }
  return out;
}

/** Halve a grey frame (box filter), for very large stills where sensor noise hides the bars. */
export function halve(gray: Uint8ClampedArray, width: number, height: number): { data: Uint8ClampedArray; width: number; height: number } {
  const w = width >> 1, h = height >> 1, out = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = 2 * y * width + 2 * x;
    out[y * w + x] = (gray[i]! + gray[i + 1]! + gray[i + width]! + gray[i + width + 1]!) >> 2;
  }
  return { data: out, width: w, height: h };
}
