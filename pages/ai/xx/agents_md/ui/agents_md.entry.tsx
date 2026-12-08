/**
 * UI for the /agents_md/matcher endpoint (see ../express/endpoints.md).
 *
 * 1. enter absolute path to *.md file (AGENTS.md, CLAUDE.md, ...) - remembered in localStorage
 * 2. "Run matcher" calls POST /agents_md/matcher
 * 3. table of all snippets: found / not found, similarity, line ranges, description, created
 * 4. click on a row highlights its match (similarity_start-end) and section (md_section_start-end)
 *    in the content of the md file and scrolls to it
 */
import React, { useEffect, useState } from "react";

import { createRoot } from "react-dom/client";

import "./agents_md.entry.css";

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

function App() {
  const [file, setFile] = useState<string>(() => localStorage.getItem(STORAGE_KEY) || "");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<MatcherResponse | null>(null);
  const [selected, setSelected] = useState<number | null>(null);

  // calls the endpoint and stores the result
  async function run() {
    localStorage.setItem(STORAGE_KEY, file);
    setLoading(true);
    setError(null);
    setSelected(null);

    try {
      const res = await fetch("/agents_md/matcher", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ file: file.trim() }),
      });

      const json = await res.json();

      if (res.ok) {
        setData(json);
      } else {
        setData(null);
        setError(json.error || `HTTP ${res.status}`);
      }
    } catch (e) {
      setData(null);
      setError(String(e));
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
    <div className="agents_md">
      <form
        className="agents_md_form"
        onSubmit={(e) => {
          e.preventDefault();
          run();
        }}
      >
        <input
          type="text"
          value={file}
          onChange={(e) => setFile(e.target.value)}
          placeholder="/absolute/path/to/AGENTS.md"
          data-testid="agents-md-file-input"
        />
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
    </div>
  );
}

createRoot(document.getElementById("app")!).render(<App />);
