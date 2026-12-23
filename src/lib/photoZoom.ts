/** Zoom and pan limits for an enlarged photo. Pure so the rules are testable. */
export const MIN_PHOTO_ZOOM = 1;
export const MAX_PHOTO_ZOOM = 5;
export const DOUBLE_TAP_ZOOM = 2.5;
export type PhotoView = { scale: number; x: number; y: number };
export const PHOTO_VIEW_RESET: PhotoView = { scale: 1, x: 0, y: 0 };

/** Keeps the zoom between 100% and 500% and never lets the picture be dragged off its frame. */
export function clampPhotoView(view: PhotoView, frameWidth: number, frameHeight: number): PhotoView {
  const scale = Math.min(MAX_PHOTO_ZOOM, Math.max(MIN_PHOTO_ZOOM, Number.isFinite(view.scale) ? view.scale : 1));
  const maxX = Math.max(0, ((scale - 1) * frameWidth) / 2);
  const maxY = Math.max(0, ((scale - 1) * frameHeight) / 2);
  return { scale, x: Math.min(maxX, Math.max(-maxX, view.x)) + 0, y: Math.min(maxY, Math.max(-maxY, view.y)) + 0 };
}
