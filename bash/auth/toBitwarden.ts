/**
 * Converts url of auth.html (the landing page of bash/auth/auth.sh) to the regular expression
 * for Bitwarden: field "URI" of the login item with match detection set to "Regular expression".
 *
 * Reason: bash/auth/auth.sh opens auth.html with a query string which identifies who is asking
 * for the credentials (e.g. ?project=...&script=...). Bitwarden should offer particular login
 * only for particular query string - no matter what schema, host or port the page is served from
 * and no matter what other parameters are before or after.
 *
 * Only the query string of the url is used (what is between ? and #), copied as it is (not decoded),
 * with characters special for regex escaped:
 *
 *   https://stopsopa.github.io/auth.html?project=https://github.com/stopsopa/stopsopa.github.io&script=scripts/secureenv.sh
 *     ->
 *   .*[?&]project=https://github\.com/stopsopa/stopsopa\.github\.io&script=scripts/secureenv\.sh(&.*)?$
 *
 *   .*[?&]    - anything before, then beginning of the query or of the next parameter
 *   (&.*)?$   - end of the url or more parameters
 *
 * Used by:
 *   - auth.html in the root of the project (transpiled toBitwarden.js is loaded there, see TRANSPILATION.md
 *     and transpile.ignore), when the page is opened directly, not by auth.sh
 *   - tests: node --test bash/auth/toBitwarden.test.ts
 *
 * Only erasable typescript syntax here - the file is also executed directly by node (native type stripping).
 *
 * Examples:
 *   toBitwarden("https://stopsopa.github.io/auth.html?a=b")              // .*[?&]a=b(&.*)?$
 *   toBitwarden("http://localhost:4339/auth.html?a=b&c=d.e#some_hash")   // .*[?&]a=b&c=d\.e(&.*)?$
 *   toBitwarden("?a=b")                                                  // .*[?&]a=b(&.*)?$
 *   toBitwarden("https://stopsopa.github.io/auth.html")                  // throws - no query string
 */

// characters with special meaning in regular expression
const SPECIAL = /[.*+?^${}()|[\]\\]/g;

export default function toBitwarden(url: string): string {
  if (typeof url !== "string") {
    throw new Error(`toBitwarden error: url should be a string, it is >${typeof url}<`);
  }

  // hash first: it can contain ? which is not the beginning of the query
  const withoutHash: string = url.trim().split("#")[0];

  const index: number = withoutHash.indexOf("?");

  if (index === -1) {
    throw new Error(`toBitwarden error: there is no query string (?name=value) in the url >${url}<`);
  }

  // & from the beginning and from the end is not part of any parameter
  const query: string = withoutHash.slice(index + 1).replace(/^&+|&+$/g, "");

  if (query === "") {
    throw new Error(`toBitwarden error: query string is empty in the url >${url}<`);
  }

  return `.*[?&]${query.replace(SPECIAL, "\\$&")}(&.*)?$`;
}
