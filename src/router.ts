import { useSyncExternalStore } from 'react';

const GAME_ROUTE_PATTERN = /^\/game\/([^/]+)\/?$/;
const listeners = new Set<() => void>();

export interface RouteLocation {
  pathname: string;
  search: string;
  searchParams: URLSearchParams;
}

function notify(): void {
  for (const listener of listeners) {
    listener();
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('popstate', notify);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): string {
  return window.location.pathname + window.location.search;
}

export function matchGameRoute(pathname: string): string | null {
  const match = pathname.match(GAME_ROUTE_PATTERN);
  const rawCode = match?.[1];
  if (rawCode === undefined) {
    return null;
  }
  try {
    return decodeURIComponent(rawCode).toUpperCase();
  } catch {
    return rawCode.toUpperCase();
  }
}

export function parseLocation(href: string): RouteLocation {
  const qIndex = href.indexOf('?');
  const pathname = qIndex === -1 ? href : href.slice(0, qIndex);
  const search = qIndex === -1 ? '' : href.slice(qIndex);
  return { pathname, search, searchParams: new URLSearchParams(search) };
}

export function navigate(to: string, { replace = false }: { replace?: boolean } = {}): void {
  if (replace) {
    window.history.replaceState(null, '', to);
  } else {
    window.history.pushState(null, '', to);
  }
  notify();
}

export function useLocation(): RouteLocation {
  const href = useSyncExternalStore(subscribe, getSnapshot, () => '/');
  return parseLocation(href);
}
