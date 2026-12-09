/**
 * Tab "Matcher": UI for the /agents_md/matcher endpoint (see ../express/ENDPOINTS.md).
 *
 * 1. enter absolute path to *.md file (AGENTS.md, CLAUDE.md, ...) - remembered in localStorage
 * 2. "Run matcher" calls POST /agents_md/matcher
 * 3. table of all snippets: found / not found, similarity, line ranges, description, created
 * 4. click on a row highlights its match (similarity_start-end) and section (md_section_start-end)
 *    in the content of the md file and scrolls to it
 *
 * Every response carries the list of all tags - passed up with onTags() to keep the list in the UI up to date.
 */
import React, { useEffect, useId, useState } from "react";

import { api } from "./api.ts";

type MatchItem = {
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
  const [selected, setSelected] = useState<number | null>(null);

  const fileId = useId();

  // calls the endpoint and stores the result
  async function run() {
    localStorage.setItem(STORAGE_KEY, file);
    setLoading(true);
    setError(null);
    setSelected(null);

    try {
      const json = await api<MatcherResponse>("POST", "/matcher", { file: file.trim() });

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
          <table className="agents_md_table" data-testid="agents-md-table">
            <thead>
              <tr>
                <th>snippet</th>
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
                  className={[
                    m.similarity_start === null ? "not_found" : "found",
                    selected === i ? "selected" : "",
                  ].join(" ")}
                  onClick={() => setSelected(selected === i ? null : i)}
                  data-testid={`agents-md-row-${i}`}
                >
                  <td>{m.snippet}</td>
                  <td>{m.similarity}%</td>
                  <td>{range(m.similarity_start, m.similarity_end)}</td>
                  <td>{range(m.md_section_start, m.md_section_end)}</td>
                  <td>{m.description ?? ""}</td>
                  <td>{m.created ?? ""}</td>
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
