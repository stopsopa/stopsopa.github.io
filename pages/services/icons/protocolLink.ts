/**
 * Links of the protocol "web+icons" of the installed app "Icons".
 *
 * Why: a https link opened from outside (terminal, AI, a note) lands in a tab of the browser, not in the
 * installed app. A protocol registered by the app (manifest.webmanifest, "protocol_handlers") does land there.
 * A link is the address of the page with "web+icons://" in the place of the origin, nothing is renamed or mapped:
 *
 *   https://stopsopa.github.io/pages/services/icons/index.html?q=trash,delete&n=outline      the page
 *           web+icons://pages/services/icons/index.html?q=trash,delete&n=outline             the link
 *
 *   open "web+icons://pages/services/icons/index.html?q=trash,delete&n=outline"
 *
 * The only detour is the one the browser forces: a protocol handler is an url with %s, and Chrome loads it with
 * the whole link, encoded, in the place of %s:
 *
 *   /pages/services/icons/index.html?pwa&link=web%2Bicons%3A%2F%2Fpages%2Fservices%2Ficons%2Findex.html%3Fq%3D...
 *
 * This file takes the page out of that (path + query + hash of the link, as they are), and icons.entry.tsx goes
 * there before anything is rendered. The stopsopa_icons skill opens the app this way.
 * No DOM here: tested with plain node, ./protocolLink.test.ts
 */

export const PROTOCOL = "web+icons";

/** key of the url the browser puts the link into, see "protocol_handlers" of manifest.webmanifest */
export const LINK_KEY = "link";

export type Page = {
  pathname: string;
  search: string;
  hash: string;
};

/**
 * Page the window was started with (location) -> page the link points to. null: there is no link, nothing to do.
 * A link which is not of this protocol or points outside of the scope of the app (scope of manifest.webmanifest)
 * is only removed from the url.
 *
 * pageOfLink({ pathname: "/pages/services/icons/index.html", search: "?pwa&link=web%2Bicons%3A%2F%2Fpages...", hash: "" }, "/pages/services/icons/")
 *   -> { pathname: "/pages/services/icons/index.html", search: "?q=trash,delete", hash: "" }
 */
export function pageOfLink(page: Page, scope: string): Page | null {
  const params = new URLSearchParams(page.search);
  const link = params.get(LINK_KEY);

  if (link === null) {
    return null;
  }

  const prefix = `${PROTOCOL}://`;

  if (link.toLowerCase().startsWith(prefix)) {
    // leading slashes removed: "web+icons:////host/path" would be read as an address of another host
    const rest = link.slice(prefix.length).replace(/^\/+/, "");

    // the origin is only needed to parse (and to resolve "..")
    const url = new URL(`/${rest}`, "http://localhost");

    if (url.pathname.startsWith(scope)) {
      return { pathname: url.pathname, search: url.search, hash: url.hash };
    }
  }

  params.delete(LINK_KEY);

  const search = params.toString();

  return { pathname: page.pathname, search: search ? `?${search}` : "", hash: page.hash };
}
