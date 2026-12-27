/**
 * Pure logic of the address bar of the installed app "Icons" (component: ./UrlBar.tsx).
 *
 * Why: the installed app (PWA, display "standalone") is a window without the address bar of the browser,
 * so the page renders its own one. This file decides where a typed or pasted address leads.
 * No DOM here, so it is tested with plain node: ./urlBarAddress.test.ts
 *
 * Unlike the original of the idea (URL_BAR.md of AgentsMD Studio, an Electron app with a random port and its own
 * protocol) the real url of the page is a good link already, so the bar shows it as it is, and there is no
 * server to ask: the address is resolved here.
 *
 * Accepted:
 *   - full address of the app:  https://host/pages/services/icons/index.html?q=trash
 *   - path from the root:       /pages/services/icons/index.html?q=trash
 *   - query or hash alone:      ?q=trash      #anchor      (of the page the window is on)
 * Refused (Error with the reason, shown to the user): empty, plain text, another origin, a path outside of the
 * scope of the app (the installed window would open it in the browser, not in itself).
 */

export type Where = {
  /** location.href of the window */
  href: string;
  /** "scope" of manifest.webmanifest: "/pages/services/icons/" */
  scope: string;
};

/** the part of an url after the origin: "/pages/services/icons/index.html?q=trash#x" */
export function pageOf(url: URL | Location): string {
  return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * Typed address -> page (path + query + hash) to navigate to. Throws when the address is not understood.
 */
export function pageOfAddress(typed: string, { href, scope }: Where): string {
  const text = typed.trim();

  const accepted = `Accepted: an address of this app (${
    new URL(scope, href).href
  }...), a path starting with "${scope}", "?query" or "#hash".`;

  if (text === "") {
    throw new Error(`The address is empty. ${accepted}`);
  }

  // anything else would be resolved as a relative path: plain text "trash" would become a page "trash"
  if (/^(https?:\/\/|\/(?!\/)|\?|#)/i.test(text) === false) {
    throw new Error(`Not an address of this app. ${accepted}`);
  }

  let url: URL;
  try {
    url = new URL(text, href);
  } catch {
    throw new Error(`Not a valid address. ${accepted}`);
  }

  const here = new URL(href);

  if (url.origin !== here.origin) {
    throw new Error(`${url.origin} is not this app (${here.origin}). ${accepted}`);
  }

  if (url.pathname.startsWith(scope) === false) {
    throw new Error(`${url.pathname} is outside of this app. ${accepted}`);
  }

  return pageOf(url);
}
