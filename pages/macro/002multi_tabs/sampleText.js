/**
 * Sample text shared by e2e tests of the macro feature (002multi_tabs.*.e2e.js), one test case per file.
 * Not a test itself (name doesn't match *.e2e.js), only imported by the tests:
 *   import text from "./sampleText.js";
 */

/**
 * Text to play with macros - use it in new tests
 * (join instead of template literal: there is a trailing space in "zzz" line which editors like to strip)
 */
const text = [
  "aaa abc ujm ddd ujm yhn hhh ol end ghj aaa",
  "bbb abc ujm ddd ujm yhn ol end ghj bbb",
  "ccc ujm ddd ujm yhn ol end ghj ccc",
  "ddd abc ujm ujm ol yhn end ghj ddd",
  "eee ujm ol  ujm yhn ghj eee",
  "",
  "zzz abc ujm ddd  ujm yhn ol end ghj ",
  "",
].join("\n");

export default text;
