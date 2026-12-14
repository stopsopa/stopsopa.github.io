/**
 * Buttons next to the header "agents_md matcher" of the page (index.html): [copy] [open in IDE] of config.json of
 * agents_md - the file ${AGENTS_MD_STORAGE}/config.json of the server (../express/lib/configFile.ts).
 * Why: config.json lives in another repository (AGENTS_MD_STORAGE), one click opens it instead of looking for it.
 *
 * The path is asked from GET /agents_md/config ("config_file"), opening is POST /agents_md/project/open
 * {"config": true} (../express/project/open.ts) through <FileLine> - the server decides what is opened, the
 * browser only says "config". Rendered by agents_md.entry.tsx into #agents_md_header_config of index.html.
 *
 * data-testid: agents-md-config (prefix of <FileLine>: agents-md-config-copy, agents-md-config-open, ...),
 * agents-md-config-error.
 */
import React, { useEffect, useState } from "react";

import { api } from "./api.ts";

import FileLine from "./FileLine.tsx";

export default function ConfigOpen() {
  // absolute path of config.json. null: not loaded yet
  const [file, setFile] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ config_file: string }>("GET", "/config")
      .then((json) => setFile(json.config_file))
      .catch((e) => setError((e as Error).message));
  }, []);

  if (error !== null) {
    return (
      <span className="agents_md_config_open_error" data-testid="agents-md-config-error">
        config.json: {error}
      </span>
    );
  }

  if (file === null) {
    return null;
  }

  return (
    <FileLine
      value={file}
      label="config.json of agents_md"
      testid="agents-md-config"
      open={{ config: true }}
      input={false}
    />
  );
}
