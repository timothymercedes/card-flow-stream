import { Code128Reader, NotFoundException, OneDReader } from "@zxing/library";

/**
 * Corrects a defect in @zxing/library 0.23's Code128Reader.findStartPattern: after any dark mark before the
 * barcode (a label border, box edge or text), `counters.slice(2)` shrinks the Int32Array to four entries and
 * the next writes are silently dropped, so the start code is misread and every real USPS GS1-128 label fails
 * with a checksum error. This is the upstream algorithm with a fixed-length shift. Idempotent.
 */
type Row = { getSize(): number; getNextSet(i: number): number; get(i: number): boolean; isRange(a: number, b: number, v: boolean): boolean };
type Patched = { findStartPattern: (row: Row) => Int32Array; __pbStartFix?: true; CODE_PATTERNS: ArrayLike<number>[]; MAX_AVG_VARIANCE: number; MAX_INDIVIDUAL_VARIANCE: number };

export function fixedFindStartPattern(row: Row): Int32Array {
  const C = Code128Reader as unknown as Patched;
  const match = (OneDReader as unknown as { patternMatchVariance: (c: Int32Array, p: ArrayLike<number>, m: number) => number }).patternMatchVariance;
  const width = row.getSize();
  const rowOffset = row.getNextSet(0);
  const counters = new Int32Array(6);
  let counterPosition = 0, patternStart = rowOffset, isWhite = false;
  for (let i = rowOffset; i < width; i++) {
    if (row.get(i) !== isWhite) { counters[counterPosition]!++; continue; }
    if (counterPosition === 5) {
      let bestVariance = C.MAX_AVG_VARIANCE, bestMatch = -1;
      for (let startCode = 103; startCode <= 105; startCode++) {
        const variance = match(counters, C.CODE_PATTERNS[startCode]!, C.MAX_INDIVIDUAL_VARIANCE);
        if (variance < bestVariance) { bestVariance = variance; bestMatch = startCode; }
      }
      if (bestMatch >= 0 && row.isRange(Math.max(0, patternStart - (i - patternStart) / 2), patternStart, false)) {
        return Int32Array.from([patternStart, i, bestMatch]);
      }
      patternStart += counters[0]! + counters[1]!;
      counters.copyWithin(0, 2);
      counters[4] = 0; counters[5] = 0;
      counterPosition--;
    } else {
      counterPosition++;
    }
    counters[counterPosition] = 1;
    isWhite = !isWhite;
  }
  throw new NotFoundException();
}

export function applyZxingCode128Fix(): void {
  const C = Code128Reader as unknown as Patched;
  if (C.__pbStartFix) return;
  C.findStartPattern = fixedFindStartPattern;
  C.__pbStartFix = true;
}
