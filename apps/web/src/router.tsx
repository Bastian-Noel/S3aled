/**
 * Client-side navigation between the app pages: no full reload, a soft cross-fade (View Transitions API when the
 * browser has it), back/forward supported. Pages keep reading window.location on mount, so each navigation simply
 * remounts the page for the new URL.
 *
 * Not intercepted: other origins, new-tab/modifier clicks, downloads, recipient pages (/<lien> and the older /download/<lien>), API paths.
 * A page can veto a navigation (e.g. an upload in progress) by calling preventDefault() on "s3aled:navigate".
 */
import { Fragment, useEffect, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";

const APP_ROUTES = new Set(["/", "/compte", "/utilisation", "/transferts", "/recevoir", "/admin", "/mentions-legales", "/confidentialite", "/conditions", "/contact", "/signaler", "/mes-donnees"]);

function routeOf(url: URL) {
  return url.pathname.replace(/\/+$/, "") || "/";
}

/**
 * The share token of a recipient page: "/<token>" (current links) or "/download/<token>" (older links). A token is
 * lowercase words or letters and digits joined by hyphens, never one of the app's own pages, so it cannot shadow them.
 */
export function shareTokenFromPath(pathname: string): string | null {
  const path = pathname.replace(/\/+$/, "");
  if (APP_ROUTES.has(path || "/")) return null;
  const legacy = /^\/download\/([^/]+)$/u.exec(path);
  if (legacy) { try { return decodeURIComponent(legacy[1]!); } catch { return null; } }
  const match = /^\/([a-z0-9]+(?:-[a-z0-9]+)*)$/u.exec(path);
  return match && match[1]!.length >= 8 ? match[1]! : null;
}

export function isAppRoute(url: URL) {
  return url.origin === window.location.origin && APP_ROUTES.has(routeOf(url));
}

/** Programmatic navigation (same rules and transition as a link click). */
export function navigate(href: string, options: { replace?: boolean } = {}) {
  window.dispatchEvent(new CustomEvent("s3aled:go", { detail: { href, replace: options.replace ?? false } }));
}

export function AppRouter({ render }: { render(path: string): ReactNode }) {
  const [location, setLocation] = useState(() => ({ path: routeOf(new URL(window.location.href)), key: 0 }));

  useEffect(() => {
    // Last URL actually rendered: lets a vetoed Back restore the address and a hash-only change be ignored.
    let shown = new URL(window.location.href);
    const go = (href: string, mode: "push" | "replace" | "pop") => {
      const url = new URL(href, window.location.href);
      if (url.pathname === shown.pathname && url.search === shown.search) { shown = url; return; }
      const veto = new CustomEvent("s3aled:navigate", { cancelable: true, detail: { href: url.href } });
      if (!window.dispatchEvent(veto)) {
        // Back/forward already changed the address: put the current page's URL back.
        if (mode === "pop") window.history.pushState(null, "", shown);
        return;
      }
      if (mode === "push") window.history.pushState(null, "", url);
      else if (mode === "replace") window.history.replaceState(null, "", url);
      shown = url;
      const apply = () => {
        flushSync(() => setLocation((current) => ({ path: routeOf(url), key: current.key + 1 })));
        if (!url.hash) window.scrollTo({ top: 0, behavior: "auto" });
      };
      const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
      const doc = document as Document & { startViewTransition?: (callback: () => void) => unknown };
      if (doc.startViewTransition && !reduced) doc.startViewTransition(apply);
      else apply();
    };

    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = (event.target as Element | null)?.closest?.("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (anchor.target && anchor.target !== "_self") return;
      if (anchor.hasAttribute("download") || anchor.dataset.reload !== undefined) return;
      const url = new URL(anchor.href);
      if (!isAppRoute(url)) return;
      // Same page and query: let the page's own handler (scroll to top / hash) do its thing.
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      event.preventDefault();
      go(url.href, "push");
    };
    const onPop = () => go(window.location.href, "pop");
    const onGo = (event: Event) => {
      const { href, replace } = (event as CustomEvent<{ href: string; replace: boolean }>).detail;
      go(href, replace ? "replace" : "push");
    };
    document.addEventListener("click", onClick);
    window.addEventListener("popstate", onPop);
    window.addEventListener("s3aled:go", onGo);
    return () => {
      document.removeEventListener("click", onClick);
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("s3aled:go", onGo);
    };
  }, []);

  return <Fragment key={location.key}>{render(location.path)}</Fragment>;
}
