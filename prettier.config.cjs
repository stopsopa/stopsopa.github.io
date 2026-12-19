/**
 * Config of prettier of the whole repository.
 *
 * Used not only by the cli (make style_check / style_fix, build.sh) but also by the dev server:
 * POST /agents_md/prettier (pages/ai/xx/agents_md/express/prettier.ts) formats texts of the agents_md UI with it.
 * Both let prettier find this file on its own, so nothing points here by name.
 *
 * WARNING: before changing the format of this file check what the installed prettier can load.
 * Now it is prettier 2: it doesn't know prettier.config.mjs (prettier 3+) nor prettier.config.ts (prettier 3.5+) -
 * such a file would be silently ignored and everything formatted with defaults (printWidth 80).
 */
module.exports = {
  printWidth: 120,
  overrides: [
    {
      files: "*.svg", // https://stopsopa.github.io/pages/node/index.rendered.html#prettier-setup
      options: {
        parser: "html",
      },
    },
  ],
};
