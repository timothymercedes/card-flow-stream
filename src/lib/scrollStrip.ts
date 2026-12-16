/** Which sides of a sideways row still hold entries out of view (1px tolerance for fractional widths). */
export function stripOverflow(scrollLeft: number, clientWidth: number, scrollWidth: number): { left: boolean; right: boolean } {
  if (!(scrollWidth > clientWidth + 1)) return { left: false, right: false };
  return { left: scrollLeft > 1, right: scrollLeft + clientWidth < scrollWidth - 1 };
}
/** How far one arrow press moves: most of what is on screen, so the next entries arrive without skipping any. */
export function stripStep(clientWidth: number): number {
  return Math.max(120, Math.round(clientWidth * 0.75));
}
