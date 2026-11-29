import { useEffect, useRef } from 'react';

/** Use the visible viewport so an iPhone keyboard cannot hide the dialog footer. */
export function usePersonalDialogViewport(open: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const viewport = window.visualViewport;
    const update = () => {
      ref.current?.style.setProperty('--personal-viewport-height', `${viewport?.height ?? window.innerHeight}px`);
      ref.current?.style.setProperty('--personal-viewport-top', `${viewport?.offsetTop ?? 0}px`);
    };
    update(); viewport?.addEventListener('resize', update); viewport?.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    return () => { viewport?.removeEventListener('resize', update); viewport?.removeEventListener('scroll', update); window.removeEventListener('resize', update); };
  }, [open]);
  return ref;
}