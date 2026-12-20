import { useEffect, useState } from 'react';
import { useLocation, useRouter } from '@tanstack/react-router';
import { BackButton } from './BackButton';
import { NATIVE_BACK_EVENT, backFallback, hasPreviousAppPage } from '@/lib/backNavigation';
import { navigationLedger, recordBackLocation } from '@/lib/backNavigationBrowser';

function existingBackLinks(root: Element) {
  return Array.from(root.querySelectorAll<HTMLAnchorElement>('a[href]')).filter(a =>
    !a.closest('[role="dialog"], [role="alertdialog"], [data-universal-back]') &&
    /^back(?:\s+to\b|$)/i.test((a.getAttribute('aria-label') ?? a.textContent ?? '').trim().replace(/^←\s*/, '')));
}

/** Declarative slot: never insert DOM nodes into a still-hydrating route. */
export function PageBack({ standalone = false }: { standalone?: boolean }) {
  const location = useLocation();
  // The page's own Back row is drawn from the first moment. It used to appear only after the page had loaded and
  // pushed everything down; it is still removed when the page turns out to have its own Back link.
  const [visible, setVisible] = useState(!standalone);
  useEffect(() => {
    const root = document.querySelector('[data-navigation-root]');
    if (!root) return;
    const sync = () => {
      const links = existingBackLinks(root);
      for (const link of links) link.classList.add('min-h-11', 'min-w-11', 'inline-flex', 'items-center');
      setVisible(!(standalone && root.querySelector('[data-page-back-slot]')) && links.length === 0);
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [location.href, standalone]);
  if (location.pathname === '/' || location.pathname.startsWith('/api/')) return null;
  return <div {...(!standalone ? { 'data-page-back-slot': '' } : {})} data-universal-back>
    {visible && <nav aria-label="Page navigation" className="mx-auto flex w-full max-w-7xl items-center px-3 py-2 sm:px-4"><BackButton /></nav>}
  </div>;
}

export function NavigationBack() {
  const router = useRouter();
  useEffect(() => {
    recordBackLocation(router.history.location);
    const unsubscribe = router.history.subscribe(({ action }) => recordBackLocation(router.history.location, action.type === 'PUSH'));
    const nativeBack = (event: Event) => {
      if (hasPreviousAppPage(navigationLedger(), router.history.location)) {
        event.preventDefault(); router.history.back();
      } else if (router.history.location.pathname !== '/') {
        event.preventDefault();
        void router.navigate({ href: backFallback(router.history.location.href), replace: true });
      }
    };
    const click = (event: MouseEvent) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const root = document.querySelector('[data-navigation-root]');
      const anchor = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null;
      if (!root || !anchor || !existingBackLinks(root).includes(anchor) || anchor.origin !== window.location.origin) return;
      if (hasPreviousAppPage(navigationLedger(), router.history.location)) {
        event.preventDefault(); event.stopPropagation(); router.history.back();
      }
    };
    window.addEventListener(NATIVE_BACK_EVENT, nativeBack);
    document.addEventListener('click', click, true);
    return () => { unsubscribe(); window.removeEventListener(NATIVE_BACK_EVENT, nativeBack); document.removeEventListener('click', click, true); };
  }, [router]);
  return <PageBack standalone />;
}
