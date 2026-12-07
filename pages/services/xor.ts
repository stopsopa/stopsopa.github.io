/** @es.ts 
{
   mode: "bundle",
  "target": "esnext",
  "format": "esm",
  "charset": "utf8",
  "minify": false,
  "extension": ".js"
}
@es.ts */

import * as LZString from "lz-string";
import { getThrow } from "envprocessor";

/**
 * xor key comes from .env (PUBLIC_XOR_PASSWORD) through envprocessor (window.process.env),
 * so /public/preprocessed.js has to be loaded on the page before this module.
 * Changing the value invalidates all previously shared links.
 *
 * Read lazily (not at import time) so a missing key doesn't break the import itself -
 * the page can catch the error and present it (xor.html shows it in a modal):
 *
 *   try { getPassword(); } catch (e) { showError(e); }
 */
export function getPassword(): string {
  return getThrow(
    "PUBLIC_XOR_PASSWORD",
    "PUBLIC_XOR_PASSWORD not found in window.process.env - is /public/preprocessed.js loaded and regenerated after adding it to .env?",
  );
}

function xor(data: string, key: string): string {
  let result = "";

  for (let i = 0; i < data.length; i++) {
    result += String.fromCharCode(data.charCodeAt(i) ^ key.charCodeAt(i % key.length));
  }

  return result;
}

export function encode(text: string): string {
  return LZString.compressToEncodedURIComponent(xor(text, getPassword()));
}

export function decode(encoded: string): string {
  const compressed = LZString.decompressFromEncodedURIComponent(encoded);

  if (compressed === null) {
    throw new Error("Invalid encoded string");
  }

  return xor(compressed, getPassword());
}
