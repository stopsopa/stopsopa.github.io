/**
 * Reads markdown from stdin and prints url which opens it in the markdown editor
 * (pages/services/markdown/index.html).
 *
 * Content has to be encoded exactly as markdown.entry.ts does it, because that is the code which decodes it:
 * lz-string compressToEncodedURIComponent() stored in query param 'd'.
 *
 * Run it through generate.sh, which loads and validates the env vars:
 *
 *   echo "# title" | /bin/bash pages/services/markdown/generate.sh
 *
 * Env vars: CLIAUTH_SCHEMA, CLIAUTH_HOSTNAME, CLIAUTH_PORT
 */

import { text } from "node:stream/consumers";
import LZString from "lz-string";

const { CLIAUTH_SCHEMA, CLIAUTH_HOSTNAME, CLIAUTH_PORT } = process.env;

const content = await text(process.stdin);

if (!content.trim()) {
  console.error("generate.ts error: no markdown provided on stdin");

  process.exit(1);
}

// URL drops the port when it is default for the schema
const url = new URL(`${CLIAUTH_SCHEMA}://${CLIAUTH_HOSTNAME}:${CLIAUTH_PORT}/pages/services/markdown/index.html`);

// searchParams escapes "+" and "$" which lz-string can produce, raw "+" would be decoded as space
url.searchParams.set("d", LZString.compressToEncodedURIComponent(content));

console.log(url.toString());
