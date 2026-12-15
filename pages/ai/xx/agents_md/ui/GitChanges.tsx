/**
 * Button next to the header "agents_md matcher" of the page (after [copy] [open in IDE] of config.json):
 * "git (n)" - opens a big modal with the changes of the git repository of AGENTS_MD_STORAGE.
 *
 * Why: everything the UI saves (snippets, projects, config.json) lands in that other repository. Here the changes
 * can be reviewed, staged / unstaged (whole files only) and committed without a terminal.
 *
 * Layout of the modal (96vw wide, almost whole height):
 *
 *   [refresh]  repo dir, branch
 *   +---------------------------------+------------------------------------------------+
 *   | tabs: Not staged (n) | Staged (n) |  diff of the selected file (MonacoDiff)        |
 *   |   [stage all] / [unstage all]   |  left: before, right: after                    |
 *   |   [+] M  snippets/a.md          |                                                |
 *   |   [+] ?? snippets/new.md        |                                                |
 *   +---------------------------------+------------------------------------------------+
 *   footer: [ commit message ............ ] [Commit]
 *
 * Endpoints: GET /git/status, GET /git/diff, POST /git/stage | /git/unstage | /git/commit
 * (../express/git/index.ts). "Diff" are both full texts (not `git diff`: it skips new files), compared in the browser:
 *   Not staged: index (or HEAD) -> file on disk,   Staged: HEAD -> index.
 *
 * Used skills: "popover-react-modal-dialog" (lib/popover/PopoverModal.tsx), "monaco-wc-react" (MonacoDiff, read only),
 * "vanilla-tabs" React mode (pages/tabs/Tabs.tsx). MonacoDiff is outside of the tabs on purpose: Monaco in a hidden
 * panel has no size.
 *
 * Rendered by agents_md.entry.tsx into #agents_md_header_git of index.html.
 *
 * data-testid: agents-md-git-open, agents-md-git (modal), agents-md-git-refresh, agents-md-git-tabs,
 * agents-md-git-unstaged-list / -staged-list, agents-md-git-stage-all, agents-md-git-unstage-all,
 * agents-md-git-row-<side>-<file>, agents-md-git-stage-<file>, agents-md-git-unstage-<file>, agents-md-git-diff,
 * agents-md-git-message, agents-md-git-commit, agents-md-git-error, agents-md-git-output.
 */
import React, { useEffect, useState } from "react";

import { MonacoDiff } from "composite-monaco-diff/react";

import { api } from "./api.ts";

import { Modal } from "../../../../../lib/popover/PopoverModal.tsx";

import { Tabs, Tab } from "../../../../tabs/Tabs.tsx";

import "./GitChanges.css";

type GitFile = {
  file: string;
  orig: string | null;
  index: string;
  worktree: string;
  staged: boolean;
  unstaged: boolean;
  untracked: boolean;
};

type GitStatus = { dir: string; branch: string; files: GitFile[] };

type Side = "staged" | "unstaged";

type GitDiff = {
  file: string;
  side: Side;
  original: string;
  modified: string;
  original_exists: boolean;
  modified_exists: boolean;
  binary: boolean;
};

// extension -> Monaco language id
const LANGUAGES: Record<string, string> = {
  md: "markdown",
  ts: "typescript",
  tsx: "typescript",
  js: "javascript",
  mjs: "javascript",
  jsx: "javascript",
  json: "json",
  sh: "shell",
  bash: "shell",
  yaml: "yaml",
  yml: "yaml",
  css: "css",
  html: "html",
  py: "python",
  rs: "rust",
  toml: "ini",
};

function languageOf(file: string): string {
  const ext = file.split(".").pop()?.toLowerCase() ?? "";

  return LANGUAGES[ext] ?? "plaintext";
}

// short code shown in front of a file (X or Y of git status)
function codeOf(f: GitFile, side: Side): string {
  if (f.untracked) {
    return "??";
  }

  return side === "staged" ? f.index : f.worktree;
}

export default function GitChanges() {
  const [open, setOpen] = useState(false);

  const [status, setStatus] = useState<GitStatus | null>(null);

  const [error, setError] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);

  // 0: not staged, 1: staged
  const [tab, setTab] = useState(0);

  const [selected, setSelected] = useState<{ file: string; side: Side } | null>(null);

  const [diff, setDiff] = useState<GitDiff | null>(null);

  const [message, setMessage] = useState("");

  const [output, setOutput] = useState<string | null>(null);

  const unstagedFiles = status?.files.filter((f) => f.unstaged) ?? [];

  const stagedFiles = status?.files.filter((f) => f.staged) ?? [];

  async function call(run: () => Promise<GitStatus & { output?: string }>) {
    setBusy(true);
    setError(null);

    try {
      const json = await run();

      setStatus({ dir: json.dir, branch: json.branch, files: json.files });

      if (typeof json.output === "string") {
        setOutput(json.output);
      }

      return json;
    } catch (e) {
      setError((e as Error).message);

      return null;
    } finally {
      setBusy(false);
    }
  }

  const refresh = () => call(() => api<GitStatus>("GET", "/git/status"));

  // count on the button: loaded once with the page, then on every opening of the modal
  useEffect(() => {
    refresh();
  }, []);

  // diff of the selected file, again after every change of the status (staging changes both sides)
  useEffect(() => {
    if (selected === null) {
      setDiff(null);

      return;
    }

    const exists = status?.files.some((f) => f.file === selected.file && f[selected.side]);

    if (!exists) {
      setSelected(null);

      return;
    }

    let cancelled = false;

    api<GitDiff>("GET", `/git/diff?file=${encodeURIComponent(selected.file)}&side=${selected.side}`)
      .then((json) => {
        if (!cancelled) {
          setDiff(json);
        }
      })
      .catch((e) => {
        if (!cancelled) {
          setDiff(null);
          setError((e as Error).message);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selected, status]);

  const stage = (files: string[]) => call(() => api<GitStatus>("POST", "/git/stage", { files }));

  const unstage = (files: string[]) => call(() => api<GitStatus>("POST", "/git/unstage", { files }));

  async function commit() {
    const json = await call(() => api<GitStatus & { output: string }>("POST", "/git/commit", { message }));

    if (json !== null) {
      setMessage("");
    }
  }

  function list(files: GitFile[], side: Side) {
    if (files.length === 0) {
      return <div className="agents_md_git_empty">nothing</div>;
    }

    return (
      <ul className="agents_md_git_list" data-testid={`agents-md-git-${side}-list`}>
        {files.map((f) => {
          const active = selected?.file === f.file && selected.side === side;

          return (
            <li
              key={f.file}
              className={active ? "agents_md_git_row agents_md_git_row_active" : "agents_md_git_row"}
              onClick={() => setSelected({ file: f.file, side })}
              data-testid={`agents-md-git-row-${side}-${f.file}`}
            >
              {side === "unstaged" ? (
                <button
                  type="button"
                  className="agents_md_git_action"
                  disabled={busy}
                  onClick={(e) => {
                    e.stopPropagation();
                    stage([f.file]);
                  }}
                  data-testid={`agents-md-git-stage-${f.file}`}
                >
                  +
                </button>
              ) : (
                <button
                  type="button"
                  className="agents_md_git_action"
                  disabled={busy}
                  onClick={(e) => {
                    e.stopPropagation();
                    unstage([f.file]);
                  }}
                  data-testid={`agents-md-git-unstage-${f.file}`}
                >
                  −
                </button>
              )}
              <span className={`agents_md_git_code agents_md_git_code_${codeOf(f, side) === "??" ? "new" : codeOf(f, side)}`}>
                {codeOf(f, side)}
              </span>
              <span className="agents_md_git_file">
                {f.orig !== null && side === "staged" ? `${f.orig} → ${f.file}` : f.file}
              </span>
            </li>
          );
        })}
      </ul>
    );
  }

  const count = status?.files.length ?? 0;

  return (
    <>
      <button
        type="button"
        className="gcp-css secondary agents_md_git_open"
        onClick={() => {
          setOpen(true);
          setOutput(null);
          refresh();
        }}
        data-testid="agents-md-git-open"
      >
        git{count > 0 ? ` (${count})` : ""}
      </button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        header="git: AGENTS_MD_STORAGE"
        width="96vw"
        animation="fade"
        buttons="between"
        {...{ class: "gcp-css agents_md_git" }}
        style={{ "--modal-margin": "12px" } as React.CSSProperties}
        data-testid="agents-md-git"
        footer={
          <>
            <input
              type="text"
              className="agents_md_git_message"
              placeholder="commit message"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && message.trim() !== "" && stagedFiles.length > 0 && !busy) {
                  commit();
                }
              }}
              data-testid="agents-md-git-message"
            />
            <button
              type="button"
              disabled={busy || message.trim() === "" || stagedFiles.length === 0}
              onClick={commit}
              data-testid="agents-md-git-commit"
            >
              Commit {stagedFiles.length} file{stagedFiles.length === 1 ? "" : "s"}
            </button>
          </>
        }
      >
        <div className="agents_md_git_top">
          <button type="button" className="secondary" disabled={busy} onClick={refresh} data-testid="agents-md-git-refresh">
            Refresh
          </button>
          {status !== null && (
            <span className="agents_md_git_repo">
              {status.dir} <b>{status.branch}</b>
            </span>
          )}
        </div>

        {error !== null && (
          <pre className="agents_md_git_error" data-testid="agents-md-git-error">
            {error}
          </pre>
        )}

        {output !== null && (
          <pre className="agents_md_git_output" data-testid="agents-md-git-output">
            {output}
          </pre>
        )}

        <div className="agents_md_git_layout">
          <div className="agents_md_git_side">
            <Tabs index={tab} onChange={setTab} data-testid="agents-md-git-tabs">
              <Tab label={`Not staged (${unstagedFiles.length})`}>
                <div className="agents_md_git_bar">
                  <button
                    type="button"
                    className="secondary"
                    disabled={busy || unstagedFiles.length === 0}
                    onClick={() => stage(unstagedFiles.map((f) => f.file))}
                    data-testid="agents-md-git-stage-all"
                  >
                    Stage all
                  </button>
                </div>
                {list(unstagedFiles, "unstaged")}
              </Tab>
              <Tab label={`Staged (${stagedFiles.length})`}>
                <div className="agents_md_git_bar">
                  <button
                    type="button"
                    className="secondary"
                    disabled={busy || stagedFiles.length === 0}
                    onClick={() => unstage(stagedFiles.map((f) => f.file))}
                    data-testid="agents-md-git-unstage-all"
                  >
                    Unstage all
                  </button>
                </div>
                {list(stagedFiles, "staged")}
              </Tab>
            </Tabs>
          </div>

          <div className="agents_md_git_diff_box">
            {diff === null ? (
              <div className="agents_md_git_empty">select a file to see its changes</div>
            ) : (
              <>
                <div className="agents_md_git_diff_sides">
                  <span>
                    {diff.side === "staged" ? "HEAD" : "index"}
                    {diff.original_exists ? "" : " (doesn't exist)"}
                  </span>
                  <span>
                    <b>{diff.file}</b> {diff.side === "staged" ? "index (staged)" : "working tree"}
                    {diff.modified_exists ? "" : " (deleted)"}
                  </span>
                </div>
                {/* MonacoDiff fills its parent: the parent has the height */}
                <div className="agents_md_git_diff no-gcp-css" data-testid="agents-md-git-diff">
                  {open && (
                    <MonacoDiff language={languageOf(diff.file)} original={diff.original} modified={diff.modified} />
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </Modal>
    </>
  );
}
