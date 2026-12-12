/**
 * Tab "Matcher": UI for the /agents_md/matcher endpoint (see ../express/ENDPOINTS.md).
 *
 * 1. enter absolute path to *.md file (AGENTS.md, CLAUDE.md, ...) - remembered in localStorage
 * 2. "Run matcher" calls POST /agents_md/matcher and loads ../config.json (config.ts - live, not bundled,
 *    so the file can be edited between runs)
 * 3. table of all snippets: matching / not matching, similarity, line ranges, description, created.
 *    Matching (green row, "yes"): similarity >= "similarity_threshold_percentage" of the config
 *    (../CONTEXT.md "config.json"). Position found by matcher but similarity below it: not matching,
 *    the row can still be clicked to see what was found.
 * 4. click on a row highlights its match (similarity_start-end) and section (md_section_start-end)
 *    in the content of the md file and scrolls to it
 *
 * 5. first column: "X" (SnippetSync.tsx) for a snippet which is not exactly the same in every md file of every
 *    project which lists it (asked with ?sync=1) - about all projects, not about the md file entered here
 *
 * Every response carries the list of all tags - passed up with onTags() to keep the list in the UI up to date.
 */
import React, { useEffect, useId, useState } from "react";

import { api, type SnippetSync } from "./api.ts";

import SnippetSyncFlag from "./SnippetSync.tsx";

import { loadConfig, CONFIG_URL, type Config } from "./config.ts";

type MatchItem = SnippetSync & {
  snippet: string;
  similarity: number;
  similarity_start: number | null;
  similarity_end: number | null;
  md_section_start: number | null;
  md_section_end: number | null;
  description: string | null;
  created: string | null;
};

type MatcherResponse = {
  md_file: string;
  list: MatchItem[];
  tags: string[];
  md_content: string;
};

const STORAGE_KEY = "agents_md_ui_file";

// true when line n (1-based) is inside start-end (both inclusive), false when range is null
function inRange(n: number, start: number | null, end: number | null) {
  return start !== null && end !== null && n >= start && n <= end;
}

function range(start: number | null, end: number | null) {
  return start === null ? "-" : `${start}-${end}`;
}

export default function MatcherTab({ onTags }: { onTags: (tags: string[]) => void }) {
  const [file, setFile] = useState<string>(() => localStorage.getItem(STORAGE_KEY) || "");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<MatcherResponse | null>(null);
  // ../config.json as it was when the current result was loaded
  const [config, setConfig] = useState<Config | null>(null);
  const [selected, setSelected] = useState<number | null>(null);

  const fileId = useId();

  // calls the endpoint and stores the result
  async function run() {
    localStorage.setItem(STORAGE_KEY, file);
    setLoading(true);
    setError(null);
    setSelected(null);

    try {
      // config with every run: a change of the file works without reloading the page
      const [json, loaded] = await Promise.all([
        api<MatcherResponse>("POST", "/matcher?sync=1", { file: file.trim() }),
        loadConfig(),
      ]);

      setConfig(loaded);

      setData(json);

      onTags(json.tags);
    } catch (e) {
      setData(null);
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  const item = data && selected !== null ? data.list[selected] : null;

  // scroll md content to the beginning of the selected match
  useEffect(() => {
    const line = item?.similarity_start ?? item?.md_section_start;

    if (line) {
      document.getElementById(`agents-md-line-${line}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }, [item]);

  // acceptance threshold of ../config.json: snippet with similarity equal or higher matches the md file
  const threshold = config?.similarity_threshold_percentage ?? 100;

  const matching = (m: MatchItem) => m.similarity_start !== null && m.similarity >= threshold;

  const lines = data ? data.md_content.replace(/\r?\n$/, "").split(/\r?\n/) : [];

  return (
    <>
      <form
        className="agents_md_form"
        onSubmit={(e) => {
          e.preventDefault();
          run();
        }}
      >
        {/* gcp-css: control first, label directly after it, placeholder must not be empty */}
        <div className="input-wrapper">
          <input
            type="text"
            id={fileId}
            value={file}
            onChange={(e) => setFile(e.target.value)}
            placeholder="/absolute/path/to/AGENTS.md"
            data-testid="agents-md-file-input"
          />
          <label htmlFor={fileId}>Absolute path to *.md file (AGENTS.md, CLAUDE.md, ...)</label>
        </div>
        <button type="submit" disabled={loading || !file.trim()} data-testid="agents-md-run-button">
          {loading ? "Running..." : "Run matcher"}
        </button>
      </form>

      {error && (
        <pre className="agents_md_error" data-testid="agents-md-error">
          {error}
        </pre>
      )}

      {data && (
        <>
          <p className="agents_md_threshold" data-testid="agents-md-threshold">
            matching: similarity ≥ {threshold}% (<code>similarity_threshold_percentage</code> of{" "}
            <a href={CONFIG_URL} target="_blank" rel="noreferrer" data-testid="agents-md-threshold-config-link">
              config.json
            </a>
            ), {data.list.filter(matching).length} of {data.list.length} snippets
          </p>

          {/*
            agents_md_table_pretty + classes of cells: look of the table, agents_md.entry.css.
            agents_md_table_clickable: a click on a row selects it (its lines are marked in the file below)
          */}
          <table
            className="agents_md_table agents_md_table_pretty agents_md_table_clickable"
            data-testid="agents-md-table"
          >
            <thead>
              <tr>
                {/* snippet not the same in md files of projects which list it (SnippetSync.tsx) */}
                <th></th>
                <th>snippet</th>
                <th>matching</th>
                <th>similarity</th>
                <th>match lines</th>
                <th>section lines</th>
                <th>description</th>
                <th>created</th>
              </tr>
            </thead>
            <tbody>
              {data.list.map((m, i) => (
                <tr
                  key={m.snippet}
                  className={[matching(m) ? "found" : "not_found", selected === i ? "selected" : ""].join(" ")}
                  onClick={() => setSelected(selected === i ? null : i)}
                  data-testid={`agents-md-row-${i}`}
                >
                  <td>
                    <SnippetSyncFlag item={m} testid={`agents-md-row-${i}-sync`} />
                  </td>
                  <td>{m.snippet}</td>
                  <td data-testid={`agents-md-row-${i}-matching`}>{matching(m) ? "yes" : "no"}</td>
                  <td>{m.similarity}%</td>
                  <td>{range(m.similarity_start, m.similarity_end)}</td>
                  <td>{range(m.md_section_start, m.md_section_end)}</td>
                  <td>{m.description ?? ""}</td>
                  <td className="agents_md_path agents_md_nowrap">{m.created ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="agents_md_file">{data.md_file}</div>

          <div className="agents_md_content" data-testid="agents-md-content">
            {lines.map((text, i) => {
              const n = i + 1;

              const cls = [
                item && inRange(n, item.md_section_start, item.md_section_end) ? "section" : "",
                item && inRange(n, item.similarity_start, item.similarity_end) ? "match" : "",
              ].join(" ");

              return (
                <div key={n} id={`agents-md-line-${n}`} className={`line ${cls}`}>
                  <span className="n">{n}</span>
                  <span className="t">{text}</span>
                </div>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}
