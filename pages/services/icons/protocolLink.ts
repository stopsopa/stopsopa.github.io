/**
 * Links of the protocol "web+icons" of the installed app "Icons".
 *
 * Why: a https link opened from outside (terminal, AI, a note) lands in a tab of the browser, not in the
 * installed app. A protocol registered by the app (manifest.webmanifest, "protocol_handlers") does land there:
 *
 *   open "web+icons://search?q=trash,delete&n=outline"
 *
 * The system starts the app, and Chrome loads the url of the manifest with the whole link in the place of %s:
 *
 *   /pages/services/icons/index.html?pwa&link=web%2Bicons%3A%2F%2Fsearch%3Fq%3Dtrash%2Cdelete%26n%3Doutline
 *
 * This file turns that into the regular url of the page (?pwa&q=trash,delete&n=outline), which icons.entry.tsx
 * sets with history.replaceState() before anything is rendered. So a link carries the same keys as the url of the
 * page (list: comment at the top of icons.entry.tsx), what is between "//" and "?" doesn't matter.
 * The stopsopa_icons skill opens the app this way. No DOM here: tested with plain node, ./protocolLink.test.ts
 */

export const PROTOCOL = "web+icons";

/** key of the url the browser puts the link into, see "protocol_handlers" of manifest.webmanifest */
export const LINK_KEY = "link";

/**
 * Query string of the page (location.search) -> query string with the link unpacked.
 * null: there is no link, nothing to do.
 *
 * searchOfLink("?pwa&link=web%2Bicons%3A%2F%2Fsearch%3Fq%3Dtrash%2Cdelete")   -> "?pwa=&q=trash,delete"
 */
export function searchOfLink(search: string): string | null {
  const params = new URLSearchParams(search);
  const link = params.get(LINK_KEY);

  if (link === null) {
    return null;
  }

  params.delete(LINK_KEY);

  // not a link of this app (the key typed by hand): only removed
  if (link.toLowerCase().startsWith(`${PROTOCOL}:`)) {
    const withoutHash = link.split("#")[0];
    const start = withoutHash.indexOf("?");
    const query = start === -1 ? "" : withoutHash.slice(start + 1);

    new URLSearchParams(query).forEach((value, key) => {
      // a link can't smuggle another link
      if (key !== LINK_KEY) {
        params.set(key, value);
      }
    });
  }

  // commas readable, as in links written by hand
  const result = params.toString().replaceAll("%2C", ",");

  return result ? `?${result}` : "";
}
