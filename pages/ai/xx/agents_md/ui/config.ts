/**
 * ../config.json of the agents_md tool (described in ../CONTEXT.md "config.json") in the browser.
 *
 * Loaded live: plain fetch of the file served by the server, not imported, so it is not a part of the bundle -
 * a change of the file is visible with the next call, no build needed. No cache.
 *
 *   const { similarity_threshold_percentage } = await loadConfig();   // 80
 *
 * Throws Error when the file can't be loaded, is not a json, or a value in it is wrong.
 */
export type Config = {
  // acceptance threshold: snippet with similarity equal or higher is "matching" the md file. Integer 0 - 100
  similarity_threshold_percentage: number;
};

// also for a link to the file (MatcherTab.tsx)
export const CONFIG_URL = "/pages/ai/xx/agents_md/config.json";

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
    return { similarity_threshold_percentage: threshold };
  }

  throw new Error(
    `config: 'similarity_threshold_percentage' in ${CONFIG_URL} has to be an integer 0 - 100, got ${JSON.stringify(
      threshold
    )}`
  );
}
