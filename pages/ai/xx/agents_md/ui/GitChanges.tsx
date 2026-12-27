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
 *   | tabs: History | Not staged | Staged |  diff of the selected file (MonacoDiff)        |
 *   |   [stage all] / [unstage all]   |  left: before, right: after                    |
 *   |   [+] M  snippets/a.md          |                                                |
 *   |   [+] ?? snippets/new.md        |                                                |
 *   +---------------------------------+------------------------------------------------+
 *   footer: [ commit message ............ ] [Commit]
 *           [ (grows with its content)      ]
 *
 * Commit message: filled with the names of the staged files (one per line) and updated live when files are staged /
 * unstaged. Text typed around that list is kept; a list changed by hand is left alone (withStagedNames()).
 * Cmd / Ctrl + Enter in it commits, Enter is a new line.
 *
 * Endpoints: GET /git/status, GET /git/diff, POST /git/stage | /git/unstage | /git/commit
 * (../express/git/index.ts). "Diff" are both full texts (not `git diff`: it skips new files), compared in the browser:
 *   Not staged: index (or HEAD) -> file on disk,   Staged: HEAD -> index.
 *
 * Pull / Push (POST /git/pull, /git/push), in the tab "History" above the commits: only the current branch. Numbers on the buttons = commits behind / ahead of
 * the remote. The remote is asked (POST /git/fetch) on every opening of the modal and on "Refresh", the background
 * poll doesn't use the network.
 *
 * Tab "History" (GET /git/history): commits of the current branch and of its upstream, the newest first. Labels show
 * where the local branch and where the remote one is, ↑ = commit not pushed yet, ↓ = not pulled yet. Other branches
 * are not shown on purpose. Loaded when the tab is opened and again when one of both sides moves.
 *
 * Diff + previous / next change + "change 3 from 5": GitDiffView.tsx.
 *
 * Keyboard: click a row (or Tab to the list), then arrow up / down selects the previous / next file and shows its diff.
 * Enter in "Not staged": the same as "+" of the selected row (stages the file).
 * Delete / Backspace (the "delete" key of a mac): popconfirm of discard for the selected file, Enter = "Yes, discard",
 * after it the file above is selected (none above: the first one left),
 * "+" of a row in "Not staged": the file below is selected after it (none below: the one above).
 * Esc = closes only the popconfirm (focus goes back to the list), the next Esc closes the modal.
 *
 * Used skills: "popover-react-modal-dialog" (lib/popover/PopoverModal.tsx), "monaco-wc-react" (MonacoDiff, read only),
 * "vanilla-tabs" React mode (pages/tabs/Tabs.tsx). MonacoDiff is outside of the tabs on purpose: Monaco in a hidden
 * panel has no size.
 *
 * Discard (throw away changes of whole files, POST /git/discard): bin button of a row, or checkboxes of the rows + bulk
 * "Discard selected" above the list. Both guarded by one shared popconfirm ("popover-react-popconfirm" skill),
 * placed next to the button which opened it.
 *   Not staged: untracked file deleted, tracked one back to the content of the index.
 *   Staged:     file back to HEAD (index and disk), added file deleted.
 *
 * Rendered by agents_md.entry.tsx into #agents_md_header_git of index.html.
 *
 * data-testid: agents-md-git-open, agents-md-git (modal), agents-md-git-refresh, agents-md-git-tabs,
 * agents-md-git-unstaged-list / -staged-list, agents-md-git-stage-all, agents-md-git-unstage-all,
 * agents-md-git-row-<side>-<file>, agents-md-git-stage-<file>, agents-md-git-unstage-<file>, agents-md-git-diff,
 * agents-md-git-message, agents-md-git-commit, agents-md-git-error, agents-md-git-output,
 * agents-md-git-check-<side>-<file>, agents-md-git-check-all-<side>, agents-md-git-<stage|unstage>-selected,
 * agents-md-git-discard-<side>-<file>, agents-md-git-discard-selected-<side>, agents-md-git-confirm,
 * agents-md-git-confirm-yes, agents-md-git-confirm-no, agents-md-git-pull, agents-md-git-push,
 * agents-md-git-tab-history, agents-md-git-history, agents-md-git-history-sync, agents-md-git-history-row-<short hash>,
 * agents-md-git-history-local, agents-md-git-history-remote, agents-md-git-shortcuts-<side>.
 */
import React, { useEffect, useRef, useState } from "react";

import { api } from "./api.ts";

import GitDiffView from "./GitDiffView.tsx";

import { Modal } from "../../../../../lib/popover/PopoverModal.tsx";

// "textarea-resize" skill: height of <textarea data-textareaautoresize> follows its content (commit message)
import "../../../../../skills_search_other_too/textarea-resize/textareaResize.ts";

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

type GitStatus = {
  dir: string;
  branch: string;
  // null: the branch has no upstream
  upstream: string | null;
  ahead: number;
  behind: number;
  // hashes of the last commits: local (null: no commit yet) and remote
  head: string | null;
  upstream_head: string | null;
  files: GitFile[];
};

type GitCommit = {
  hash: string;
  short: string;
  author: string;
  date: string;
  subject: string;
  // local: not pushed yet, remote: not pulled yet
  where: "both" | "local" | "remote";
};

type GitHistory = { commits: GitCommit[]; limit: number };

const WHERE: Record<GitCommit["where"], { sign: string; label: string }> = {
  both: { sign: "•", label: "local and remote" },
  local: { sign: "↑", label: "not pushed yet" },
  remote: { sign: "↓", label: "not pulled yet" },
};

// index of the tab "History"
const HISTORY_TAB = 0;

// after a successful commit the tab "History" is opened with this delay
const HISTORY_AFTER_COMMIT_MS = 1000;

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

/**
 * Commit message with the list of staged files replaced: "before" is the list put there the last time, "now" the
 * current one (names separated with \n).
 *   - empty message: the list
 *   - the old list is still there (as whole lines): replaced, text around it stays
 *   - no list so far, only text of the user: the list is added below
 *   - the list was changed by the user: the message is theirs, nothing is touched
 */
function withStagedNames(message: string, before: string, now: string): string {
  if (message.trim() === "") {
    return now;
  }

  if (before === "") {
    return now === "" ? message : `${message.trimEnd()}\n${now}`;
  }

  // \n on both sides: only whole lines match
  const padded = `\n${message}\n`;

  const at = padded.indexOf(`\n${before}\n`);

  if (at === -1) {
    return message;
  }

  const middle = now === "" ? "\n" : `\n${now}\n`;

  return (padded.slice(0, at) + middle + padded.slice(at + before.length + 2)).slice(1, -1);
}

// how often the status is asked in the background (count + bell on the button)
const POLL_MS = 5000;

const REFRESH_EVENT = "agents_md:git-refresh";

/**
 * Ask the button for a fresh status now (quietly, like the poll). Called by agents_md.entry.tsx when the main tab
 * "Projects" or "Snippets" is entered - places where changes of the repository are made.
 *
 *   import { refreshGitStatus } from "./GitChanges.tsx";
 *   refreshGitStatus();
 */
export function refreshGitStatus() {
  window.dispatchEvent(new Event(REFRESH_EVENT));
}

// bell next to "git" when the repository has changes: 1em (size of the text of the button), shakes periodically
// (animation in GitChanges.css)
function BellIcon() {
  return (
    <svg
      className="agents_md_git_bell"
      viewBox="0 0 24 24"
      width="1em"
      height="1em"
      fill="currentColor"
      aria-hidden="true"
      data-testid="agents-md-git-bell"
    >
      <path d="M12 22c1.1 0 2-.9 2-2h-4c0 1.1.89 2 2 2zm6-6v-5c0-3.07-1.64-5.64-4.5-6.32V4c0-.83-.67-1.5-1.5-1.5s-1.5.67-1.5 1.5v.68C7.63 5.36 6 7.92 6 11v5l-2 2v1h16v-1l-2-2z" />
    </svg>
  );
}

// bin icon of the discard button of a row (Material "delete" outline), color of the button text
function BinIcon() {
  return (
    <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor" aria-hidden="true" style={{ display: "block" }}>
      <path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM8 9h8v10H8V9zm7.5-5l-1-1h-5l-1 1H5v2h14V4h-3.5z" />
    </svg>
  );
}

export default function GitChanges() {
  const [open, setOpen] = useState(false);

  const [status, setStatus] = useState<GitStatus | null>(null);

  const [error, setError] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);

  // the remote is being asked where it is (POST /git/fetch)
  const [fetching, setFetching] = useState(false);

  const [history, setHistory] = useState<GitHistory | null>(null);

  // 0: history (HISTORY_TAB, shown on every opening of the modal), 1: not staged, 2: staged
  const [tab, setTab] = useState(HISTORY_TAB);

  const [selected, setSelected] = useState<{ file: string; side: Side } | null>(null);

  const [diff, setDiff] = useState<GitDiff | null>(null);

  const [message, setMessage] = useState("");

  const [output, setOutput] = useState<string | null>(null);

  // checked rows of both lists (bulk operations)
  const [checked, setChecked] = useState<Record<Side, string[]>>({ unstaged: [], staged: [] });

  // what "Yes" of the popconfirm discards
  const [pending, setPending] = useState<{ files: string[]; side: Side } | null>(null);

  const confirm = useRef<HTMLDivElement>(null);

  const confirmYes = useRef<HTMLButtonElement>(null);

  const unstagedFiles = status?.files.filter((f) => f.unstaged) ?? [];

  const stagedFiles = status?.files.filter((f) => f.staged) ?? [];

  const stagedNames = stagedFiles.map((f) => f.file).join("\n");

  // the list which is now in the commit message
  const namesInMessage = useRef("");

  // commit message follows the staged files
  useEffect(() => {
    const before = namesInMessage.current;

    namesInMessage.current = stagedNames;

    setMessage((message) => withStagedNames(message, before, stagedNames));
  }, [stagedNames]);

  async function call(run: () => Promise<GitStatus & { output?: string }>) {
    setBusy(true);
    setError(null);

    try {
      const json = await run();

      setStatus(json);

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

  // local status at once, then the remote: its answer can take seconds, lists of files stay usable in the meantime
  async function refreshWithRemote() {
    await refresh();

    setFetching(true);

    try {
      setStatus(await api<GitStatus>("POST", "/git/fetch"));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setFetching(false);
    }
  }

  function sync(action: "pull" | "push") {
    setOutput(null);

    return call(() => api<GitStatus & { output: string }>("POST", `/git/${action}`));
  }

  // history: when its tab is opened, and again when the local or the remote branch moves (commit, pull, push, fetch)
  useEffect(() => {
    if (!open || tab !== HISTORY_TAB) {
      return;
    }

    let cancelled = false;

    api<GitHistory>("GET", "/git/history")
      .then((json) => {
        if (!cancelled) {
          setHistory(json);
        }
      })
      .catch((e) => {
        if (!cancelled) {
          setError((e as Error).message);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, tab, status?.branch, status?.head, status?.upstream_head]);

  // count + bell on the button: loaded with the page, on every opening of the modal, and quietly (no busy, no
  // error shown) every POLL_MS, when the window gets focus and on refreshGitStatus() - changes come from the UI and from outside
  useEffect(() => {
    refresh();

    const poll = () =>
      api<GitStatus>("GET", "/git/status")
        .then(setStatus)
        .catch(() => {});

    const timer = setInterval(poll, POLL_MS);

    window.addEventListener("focus", poll);

    window.addEventListener(REFRESH_EVENT, poll);

    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", poll);
      window.removeEventListener(REFRESH_EVENT, poll);
    };
  }, []);

  // diff of the selected file, again after every change of the status (staging changes both sides)
  useEffect(() => {
    if (selected === null) {
      setDiff(null);

      return;
    }

    const exists = status?.files.some((f) => f.file === selected.file && f[selected.side]);

    if (!exists) {
      // only when it is still the selected one: discard() might have already selected another file
      setSelected((current) => (current === selected ? null : current));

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

  // checked files which are no longer in their list are dropped (after stage / unstage / discard / commit)
  useEffect(() => {
    setChecked((checked) => ({
      unstaged: checked.unstaged.filter((file) => unstagedFiles.some((f) => f.file === file)),
      staged: checked.staged.filter((file) => stagedFiles.some((f) => f.file === file)),
    }));
  }, [status]);

  function toggle(side: Side, file: string) {
    setChecked((checked) => ({
      ...checked,
      [side]: checked[side].includes(file) ? checked[side].filter((f) => f !== file) : [...checked[side], file],
    }));
  }

  // popconfirm next to the button which was clicked
  function askDiscard(e: React.MouseEvent<HTMLButtonElement>, files: string[], side: Side) {
    e.stopPropagation();

    openConfirm(e.currentTarget, files, side);
  }

  // "Yes" gets the focus: Enter confirms. Closing the popconfirm gives the focus back to where it was
  function openConfirm(source: HTMLElement, files: string[], side: Side) {
    setPending({ files, side });

    (confirm.current as any).showPopover({ source });

    confirmYes.current?.focus();
  }

  async function discard() {
    confirm.current?.hidePopover();

    if (pending !== null) {
      const { files, side } = pending;

      // the list as it was before, to know what was above
      const before = (side === "staged" ? stagedFiles : unstagedFiles).map((f) => f.file);

      const json = await call(() => api<GitStatus>("POST", "/git/discard", pending));

      setPending(null);

      if (json !== null) {
        selectAbove(json, before, files, side);
      }
    }
  }

  // after a discard: select the closest file above the discarded one, none above: the first one left.
  // A selected file which wasn't discarded stays selected
  function selectAbove(json: GitStatus, before: string[], discarded: string[], side: Side) {
    if (selected !== null && json.files.some((f) => f.file === selected.file && f[selected.side])) {
      return;
    }

    const from = selected?.side === side && discarded.includes(selected.file) ? selected.file : discarded[0];

    const left = json.files.filter((f) => f[side]).map((f) => f.file);

    const above = before.slice(0, Math.max(before.indexOf(from), 0)).filter((file) => left.includes(file));

    const file = above.at(-1) ?? left[0];

    setSelected(file === undefined ? null : { file, side });
  }

  const stage = (files: string[]) => call(() => api<GitStatus>("POST", "/git/stage", { files }));

  // "+" of a row: after it the closest file left in the list is selected, the one below first, none below: the one above
  async function stageRow(file: string) {
    const before = unstagedFiles.map((f) => f.file);

    const json = await stage([file]);

    if (json === null) {
      return;
    }

    const left = json.files.filter((f) => f.unstaged).map((f) => f.file);

    const at = before.indexOf(file);

    const isLeft = (name: string) => name !== file && left.includes(name);

    const next = before.slice(at + 1).find(isLeft) ?? before.slice(0, at).findLast(isLeft);

    setSelected(next === undefined ? null : { file: next, side: "unstaged" });
  }

  const unstage = (files: string[]) => call(() => api<GitStatus>("POST", "/git/unstage", { files }));

  async function commit() {
    const json = await call(() => api<GitStatus & { output: string }>("POST", "/git/commit", { message }));

    if (json !== null) {
      setMessage("");

      // not when the user has opened another tab in the meantime
      setTimeout(() => setTab((current) => (current === tab ? HISTORY_TAB : current)), HISTORY_AFTER_COMMIT_MS);
    }
  }

  // above a list: [x] all, stage / unstage all, stage / unstage selected, discard selected
  function bar(files: GitFile[], side: Side) {
    const selected = checked[side];

    const all = files.length > 0 && selected.length === files.length;

    const move = side === "unstaged" ? stage : unstage;

    const verb = side === "unstaged" ? "Stage" : "Unstage";

    return (
      <div className="agents_md_git_bar">
        <div className="checkbox-wrapper agents_md_git_check">
          <input
            type="checkbox"
            checked={all}
            disabled={files.length === 0}
            onChange={() => setChecked((checked) => ({ ...checked, [side]: all ? [] : files.map((f) => f.file) }))}
            aria-label="select all"
            data-testid={`agents-md-git-check-all-${side}`}
          />
        </div>
        <button
          type="button"
          className="secondary"
          disabled={busy || files.length === 0}
          onClick={() => move(files.map((f) => f.file))}
          data-testid={side === "unstaged" ? "agents-md-git-stage-all" : "agents-md-git-unstage-all"}
        >
          {verb} all
        </button>
        {/* bulk operations of the checked rows: shown only when at least one row is checked */}
        {selected.length > 0 && (
          <>
            <button
              type="button"
              className="secondary agents_md_git_bulk_icon"
              disabled={busy}
              onClick={() => move(selected)}
              aria-label={`${verb.toLowerCase()} ${selected.length} selected files`}
              data-testid={`agents-md-git-${verb.toLowerCase()}-selected`}
            >
              {side === "unstaged" ? "+" : "−"}
            </button>
            <button
              type="button"
              className="agents_md_git_bulk_discard"
              disabled={busy}
              onClick={(e) => askDiscard(e, selected, side)}
              aria-label={`discard changes of ${selected.length} selected files`}
              data-testid={`agents-md-git-discard-selected-${side}`}
            >
              <BinIcon />
            </button>
          </>
        )}
      </div>
    );
  }

  // arrow up / down in a list: previous / next file, its diff is loaded by the effect above.
  // Nothing selected in this list yet: down = first file, up = last one
  function moveSelection(e: React.KeyboardEvent<HTMLUListElement>, files: GitFile[], side: Side) {
    if ((e.key !== "ArrowDown" && e.key !== "ArrowUp") || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) {
      return;
    }

    // no scrolling of the list by the browser
    e.preventDefault();

    const down = e.key === "ArrowDown";

    const current = selected?.side === side ? files.findIndex((f) => f.file === selected.file) : -1;

    const wanted = current === -1 ? (down ? 0 : files.length - 1) : current + (down ? 1 : -1);

    const next = Math.min(Math.max(wanted, 0), files.length - 1);

    if (next !== current) {
      setSelected({ file: files[next].file, side });

      e.currentTarget.children[next]?.scrollIntoView({ block: "nearest" });
    }
  }

  // Delete / Backspace in a list: the same as the bin button of the selected row
  function deleteSelected(e: React.KeyboardEvent<HTMLUListElement>, files: GitFile[], side: Side) {
    if ((e.key !== "Delete" && e.key !== "Backspace") || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) {
      return;
    }

    const index = selected?.side === side ? files.findIndex((f) => f.file === selected.file) : -1;

    const bin = e.currentTarget.children[index]?.querySelector<HTMLElement>(".agents_md_git_discard");

    if (busy || !bin) {
      return;
    }

    e.preventDefault();

    openConfirm(bin, [files[index].file], side);
  }

  // Enter in "Not staged": the same as "+" of the selected row.
  // Only when the list itself has the focus: Enter on a button of a row is already a click of that button.
  // e.repeat: holding Enter would stage file after file
  function stageSelected(e: React.KeyboardEvent<HTMLUListElement>, files: GitFile[], side: Side) {
    if (e.key !== "Enter" || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) {
      return;
    }

    if (side !== "unstaged" || e.target !== e.currentTarget || e.repeat || busy) {
      return;
    }

    if (selected?.side === side && files.some((f) => f.file === selected.file)) {
      e.preventDefault();

      stageRow(selected.file);
    }
  }

  function list(files: GitFile[], side: Side) {
    if (files.length === 0) {
      return <div className="agents_md_git_empty">nothing</div>;
    }

    return (
      // tabIndex: a click on a row focuses the list, so arrows work right after it
      <ul
        className="agents_md_git_list"
        tabIndex={0}
        aria-label={side === "staged" ? "staged files" : "not staged files"}
        onKeyDown={(e) => {
          moveSelection(e, files, side);
          deleteSelected(e, files, side);
          stageSelected(e, files, side);
        }}
        data-testid={`agents-md-git-${side}-list`}
      >
        {files.map((f) => {
          const active = selected?.file === f.file && selected.side === side;

          return (
            <li
              key={f.file}
              className={active ? "agents_md_git_row agents_md_git_row_active" : "agents_md_git_row"}
              aria-current={active}
              onClick={() => setSelected({ file: f.file, side })}
              data-testid={`agents-md-git-row-${side}-${f.file}`}
            >
              <div className="checkbox-wrapper agents_md_git_check" onClick={(e) => e.stopPropagation()}>
                <input
                  type="checkbox"
                  checked={checked[side].includes(f.file)}
                  onChange={() => toggle(side, f.file)}
                  aria-label={`select ${f.file}`}
                  data-testid={`agents-md-git-check-${side}-${f.file}`}
                />
              </div>
              {/* +/− and bin joined into one small group */}
              <span className="agents_md_git_buttons">
                {side === "unstaged" ? (
                  <button
                    type="button"
                    className="agents_md_git_action"
                    disabled={busy}
                    onClick={(e) => {
                      e.stopPropagation();
                      stageRow(f.file);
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
                <button
                  type="button"
                  className="agents_md_git_action agents_md_git_discard"
                  disabled={busy}
                  onClick={(e) => askDiscard(e, [f.file], side)}
                  aria-label={`discard changes of ${f.file}`}
                  data-testid={`agents-md-git-discard-${side}-${f.file}`}
                >
                  <BinIcon />
                </button>
              </span>
              <span
                className={`agents_md_git_code agents_md_git_code_${
                  codeOf(f, side) === "??" ? "new" : codeOf(f, side)
                }`}
              >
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

  // keyboard shortcuts of a list, under it (an empty list has none)
  function shortcuts(files: GitFile[], side: Side) {
    if (files.length === 0) {
      return null;
    }

    return (
      <div className="agents_md_git_shortcuts" data-testid={`agents-md-git-shortcuts-${side}`}>
        <div>click a file, then:</div>
        <div>
          <kbd>↑</kbd> <kbd>↓</kbd> previous / next file
        </div>
        {side === "unstaged" && (
          <div>
            <kbd>Enter</kbd> stage the file
          </div>
        )}
        <div>
          <kbd>Delete</kbd> discard changes of the file: <kbd>Enter</kbd> confirms, <kbd>Esc</kbd> cancels
        </div>
        {side === "staged" && (
          <div>
            <kbd>Cmd / Ctrl</kbd> + <kbd>Enter</kbd> in the commit message: commit
          </div>
        )}
      </div>
    );
  }

  // Pull / Push of the current branch, above the history
  function syncBar() {
    return (
      <div className="agents_md_git_bar">
        {/* pull is active also with nothing known to pull: the number is only as fresh as the last fetch */}
        <button
          type="button"
          className="secondary"
          disabled={busy || fetching || status === null || status.upstream === null}
          onClick={() => sync("pull")}
          data-testid="agents-md-git-pull"
        >
          Pull{status !== null && status.behind > 0 ? ` ↓${status.behind}` : ""}
        </button>
        {/* no upstream: the first push creates the branch on origin */}
        <button
          type="button"
          className="secondary"
          disabled={
            busy ||
            fetching ||
            status === null ||
            status.head === null ||
            (status.upstream !== null && status.ahead === 0)
          }
          onClick={() => sync("push")}
          data-testid="agents-md-git-push"
        >
          Push{status !== null && status.ahead > 0 ? ` ↑${status.ahead}` : ""}
        </button>
      </div>
    );
  }

  function historyList() {
    if (status === null || history === null) {
      return <div className="agents_md_git_empty">loading...</div>;
    }

    const { branch, upstream, ahead, behind } = status;

    return (
      <div data-testid="agents-md-git-history">
        <div className="agents_md_git_history_sync" data-testid="agents-md-git-history-sync">
          <b>{branch}</b>{" "}
          {upstream === null ? (
            "has no remote branch yet"
          ) : ahead === 0 && behind === 0 ? (
            <>
              is in the same place as <b>{upstream}</b>
            </>
          ) : (
            <>
              is {[ahead > 0 && `${ahead} ahead of`, behind > 0 && `${behind} behind`].filter(Boolean).join(" and ")}{" "}
              <b>{upstream}</b>
            </>
          )}
          {fetching && " (checking the remote...)"}
        </div>
        <ul className="agents_md_git_list">
          {history.commits.map((c) => (
            <li
              key={c.hash}
              className={`agents_md_git_history_row agents_md_git_history_${c.where}`}
              data-testid={`agents-md-git-history-row-${c.short}`}
            >
              <span className="agents_md_git_history_sign" role="img" aria-label={WHERE[c.where].label}>
                {WHERE[c.where].sign}
              </span>
              <div className="agents_md_git_history_text">
                <div>
                  {c.hash === status.head && (
                    <span className="agents_md_git_history_label" data-testid="agents-md-git-history-local">
                      {branch}
                    </span>
                  )}
                  {c.hash === status.upstream_head && (
                    <span
                      className="agents_md_git_history_label agents_md_git_history_label_remote"
                      data-testid="agents-md-git-history-remote"
                    >
                      {upstream}
                    </span>
                  )}
                  {c.subject}
                </div>
                <div className="agents_md_git_history_meta">
                  {c.short} · {new Date(c.date).toLocaleString()} · {c.author}
                </div>
              </div>
            </li>
          ))}
        </ul>
        {history.commits.length === 0 && <div className="agents_md_git_empty">no commits yet</div>}
        {history.commits.length === history.limit && (
          <div className="agents_md_git_empty">only the last {history.limit} commits are shown</div>
        )}
      </div>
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
          setTab(HISTORY_TAB);
          setOutput(null);
          refreshWithRemote();
        }}
        data-testid="agents-md-git-open"
      >
        git{count > 0 ? ` (${count})` : ""}
        {count > 0 && <BellIcon />}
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
          // own flex row: the button stays at the top border of the message, also when the message grows
          <div className="agents_md_git_commit">
            {/* gcp-css field: control first, label directly after it, placeholder must not be empty */}
            <div className="input-wrapper agents_md_git_message">
              <textarea
                id="agents_md_git_message"
                rows={1}
                data-textareaautoresize="agents_md_git_message"
                placeholder=" "
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    (e.metaKey || e.ctrlKey) &&
                    message.trim() !== "" &&
                    stagedFiles.length > 0 &&
                    !busy
                  ) {
                    commit();
                  }
                }}
                data-testid="agents-md-git-message"
              />
              <label htmlFor="agents_md_git_message">Commit message</label>
            </div>
            <button
              type="button"
              disabled={busy || message.trim() === "" || stagedFiles.length === 0}
              onClick={commit}
              data-testid="agents-md-git-commit"
            >
              Commit {stagedFiles.length} file{stagedFiles.length === 1 ? "" : "s"}
            </button>
          </div>
        }
      >
        <div className="agents_md_git_top">
          <button
            type="button"
            className="secondary"
            disabled={busy || fetching}
            onClick={refreshWithRemote}
            data-testid="agents-md-git-refresh"
          >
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

        {/* one popconfirm for all discard buttons, placed next to the one which opened it (askDiscard) */}
        <div
          ref={confirm}
          id="agents_md_git_confirm"
          popover="auto"
          data-popover
          className="bottom agents_md_git_confirm"
          data-testid="agents-md-git-confirm"
        >
          <p>
            Discard changes of{" "}
            {pending?.files.length === 1 ? <b>{pending.files[0]}</b> : `${pending?.files.length ?? 0} files`}?
          </p>
          <p className="agents_md_git_confirm_note">
            {pending?.side === "staged"
              ? "Back to HEAD (staged and on disk), added files are deleted."
              : "Back to the staged version, untracked files are deleted."}{" "}
            Can't be undone.
          </p>
          <div className="agents_md_git_confirm_buttons">
            <button
              type="button"
              className="secondary"
              popoverTarget="agents_md_git_confirm"
              popoverTargetAction="hide"
              data-testid="agents-md-git-confirm-no"
            >
              No
            </button>
            <button ref={confirmYes} type="button" onClick={discard} data-testid="agents-md-git-confirm-yes">
              Yes, discard
            </button>
          </div>
        </div>

        <div className="agents_md_git_layout">
          <div className="agents_md_git_side">
            <Tabs index={tab} onChange={setTab} data-testid="agents-md-git-tabs">
              <Tab label="History" buttonProps={{ "data-testid": "agents-md-git-tab-history" }}>
                {syncBar()}
                {historyList()}
              </Tab>
              <Tab label={`Not staged (${unstagedFiles.length})`}>
                {bar(unstagedFiles, "unstaged")}
                {list(unstagedFiles, "unstaged")}
                {shortcuts(unstagedFiles, "unstaged")}
              </Tab>
              {/* light green button + panel: visually different from "Not staged" */}
              <Tab
                label={`Staged (${stagedFiles.length})`}
                className="agents_md_git_staged"
                buttonProps={{ className: "agents_md_git_staged" }}
              >
                {bar(stagedFiles, "staged")}
                {list(stagedFiles, "staged")}
                {shortcuts(stagedFiles, "staged")}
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
                {open && (
                  <GitDiffView
                    id={`${diff.side}:${diff.file}`}
                    language={languageOf(diff.file)}
                    original={diff.original}
                    modified={diff.modified}
                  />
                )}
              </>
            )}
          </div>
        </div>
      </Modal>
    </>
  );
}
