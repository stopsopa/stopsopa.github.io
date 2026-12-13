/**
 * config.json of the agents_md tool (described in ../CONTEXT.md "config.json") in the browser.
 *
 * Which file: the one env var AGENTS_MD_MATCHER_CONFIG of the server points to (relative to the root of the
 * repository or absolute, it can live in another repository) - the same file matcher and express read. The
 * browser can't know that path, so it asks the server: GET /agents_md/config (../express/config.ts).
 * (It used to fetch the static /pages/ai/xx/agents_md/config.json - wrong as soon as the env var named another file.)
 *
 * Loaded live: asked with every call, not imported, so it is not a part of the bundle -
 * a change of the file is visible with the next call, no build and no restart needed. No cache.
 *
 *   const { similarity_threshold_percentage } = await loadConfig();   // 80
 *
 *   const { open_in_ide_command } = await loadConfig();   // default command of a project which opens a file in an IDE
 *
 * Throws Error when the file can't be loaded, is not a json, or a value in it is wrong.
 */
export type Config = {
  // acceptance threshold: snippet with similarity equal or higher is "matching" the md file. Integer 0 - 100
  similarity_threshold_percentage: number;
  // default "open_command" of a project (../express/lib/openCommand.ts), the form of a new project starts with it.
  // null: not in the config
  open_in_ide_command: string | null;
};

// also for a link to the config (MatcherTab.tsx): the endpoint, it shows the content + "config_file" (path of the file)
export const CONFIG_URL = "/agents_md/config";

export async function loadConfig(): Promise<Config> {
  const res = await fetch(CONFIG_URL, { cache: "no-store" });

  if (!res.ok) {
    throw new Error(`config: ${CONFIG_URL} can't be loaded (status ${res.status})`);
  }

  let json: any;

  try {
    json = await res.json();
  } catch (e) {
    throw new Error(`config: ${CONFIG_URL} is not a valid json`);
  }

  const threshold = json?.similarity_threshold_percentage;

  if (Number.isInteger(threshold) && threshold >= 0 && threshold <= 100) {
    return {
      similarity_threshold_percentage: threshold,
      open_in_ide_command: typeof json?.open_in_ide_command === "string" ? json.open_in_ide_command : null,
    };
  }

  throw new Error(
    `config: 'similarity_threshold_percentage' in ${CONFIG_URL} has to be an integer 0 - 100, got ${JSON.stringify(
      threshold
    )}`
  );
}
