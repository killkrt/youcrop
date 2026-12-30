import { type MouseEvent, type ReactNode, useSyncExternalStore } from 'react';

/** The path of the current page. Follows `navigate` and the browser's buttons. */
export function usePath(): string {
  return useSyncExternalStore(subscribe, () => window.location.pathname);
}

export function navigate(path: string): void {
  window.history.pushState(null, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

/** A link to another page of the app, opened without loading the app again. */
export function Link({ to, children }: { to: string; children: ReactNode }) {
  const open = (event: MouseEvent) => {
    // Leave "open in a new tab" and the like to the browser.
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(to);
  };
  return (
    <a href={to} onClick={open}>
      {children}
    </a>
  );
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener('popstate', onChange);
  return () => window.removeEventListener('popstate', onChange);
}
