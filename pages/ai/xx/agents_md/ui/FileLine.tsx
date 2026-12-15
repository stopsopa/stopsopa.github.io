/**
 * THE way to present a file (or a command) in the UI of agents_md: its full path in a read only input, a button
 * which copies it, and - for a file the server can open - the command which opens it in the IDE and the button
 * "open in IDE". Use it wherever an absolute path of a file is shown (../CONTEXT.md "Presenting files").
 *
 *   // only a text to copy: a path, a command to run in a terminal
 *   <FileLine value={`/bin/bash "${report}"`} label="command which runs the report" testid="agents-md-report-run" />
 *
 *   // md file of a project: + the line with the command which opens it + "open in IDE"
 *   <FileLine
 *     value="/abs/play-app/AGENTS.md"
 *     label="AGENTS.md of github.com:stopsopa__play-app.git"
 *     testid="agents-md-propagate-path-github.com:stopsopa__play-app.git-AGENTS.md"
 *     open={{ name: "github.com:stopsopa__play-app.git", md_file: "AGENTS.md", line: 12 }}
 *   />
 *
 *   // more lines (commands to paste to a terminal): a read only textarea instead of the input, as high as its
 *   // content ("textarea-resize" skill). "multiline" = its id for that library: unique on the page, letters,
 *   // digits, - and _, starting with a letter
 *   <FileLine
 *     value={"mkdir -p '/abs/play-app'\ncd '/abs/play-app'\ngit clone 'git@github.com:stopsopa/play-app.git' ."}
 *     label="commands which clone the repository"
 *     testid="agents-md-project-clone"
 *     multiline="agents-md-project-clone"
 *   />
 *
 *   // only the buttons, no inputs - for a place with no room for a field (a cell of a table): [copy] [open in IDE]
 *   // in one line. "copy" copies the value, the command of the IDE is not shown (and not asked from the server)
 *   <FileLine value={project.project_dir_abs} label="directory of the project" testid="agents-md-projects-dir-x"
 *     open={{ name: project.name, md_file: "AGENTS.md" }} input={false} />
 *
 *   // file of a report (anything inside of AGENTS_MD_STORAGE/reports)
 *   <FileLine value={report} label="update.sh of the report" testid="agents-md-report-file" open={{ file: report }} />
 *
 * What is rendered:
 *   line 1: [ value, read only, a click selects all of it ] [copy]       ("multiline": a textarea as wide as its
 *           longest line - not stretched - copy on its right)
 *   line 2: [ full command which opens the file in the IDE ] [copy] [open in IDE]      (only with "open")
 *
 * input={false}: [copy] [open in IDE] only (the second one with "open"), side by side.
 *
 * "open" is the body of POST /agents_md/project/open (../express/project/open.ts) - what the server is allowed
 * to open: an md file of a project ({ name, md_file }) or a file of a report ({ file }), + optional line / column.
 *   - the command of line 2 is asked from the server with "dryrun": true (nothing is started): the command of the
 *     project / of config.json with the placeholders filled in, one line ready to paste to a terminal
 *   - "open in IDE" sends the same request without "dryrun": the server runs it
 *   - the server refuses (not allowed, wrong project ...): the reason is shown in line 2, in red
 *   - an md file of a project which doesn't exist right now (repository not cloned yet): line 2 and the button
 *     are there anyway - the command can be built without the file. "open in IDE" pressed while the file is
 *     still missing: the tooltip says so. Pressed after the repository was brought: it opens.
 *
 * Feedback: dark tooltip above the pressed button - "copied", "opened" or the error ("popover-react-tooltip" skill:
 * popover="hint" placed with showPopover({ source }); popover.css is imported in agents_md.entry.tsx).
 * No "title" attributes: buttons have aria-label.
 *
 * data-testid, from "testid": [testid] (input), [testid]-copy, [testid]-command, [testid]-command-copy,
 * [testid]-open, [testid]-tip.
 */
import React, { useEffect, useId, useRef, useState } from "react";

import { api } from "./api.ts";

// "textarea-resize" skill: height of <textarea data-textareaautoresize> follows its content ("multiline")
import "../../../../../skills_search_other_too/textarea-resize/textareaResize.ts";

import "./FileLine.css";

// what the server opens: an md file of a project, a file of a report, config.json of agents_md or a snippet.
// Body of POST /agents_md/project/open
export type OpenTarget = (
  | { name: string; md_file: string }
  | { file: string }
  | { config: true }
  // path of a snippet relative to AGENTS_MD_STORAGE/snippets
  | { snippet: string }
) & {
  // 1-based, default 1
  line?: number;
  column?: number;
};

type Props = {
  // the text: shown in the input and copied (usually an absolute path of a file)
  value: string;
  // what it is, for aria-label of the input and of the buttons: "AGENTS.md of github.com:a__b.git"
  label: string;
  // prefix of data-testid of everything inside, see the top comment
  testid: string;
  // given: line 2 with the command which opens the file in the IDE + "open in IDE"
  open?: OpenTarget;
  // given: the value has more lines - a read only textarea as high as its content instead of the input.
  // The value of this prop is the id for the "textarea-resize" library (data-textareaautoresize): unique on the page
  multiline?: string;
  // false: no inputs, only the buttons "copy" (of the value) and - with "open" - "open in IDE". Default: true
  input?: boolean;
};

// the "copy" icon (two sheets)
function CopyIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="9" y="9" width="12" height="12" rx="2"></rect>
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
    </svg>
  );
}

export default function FileLine({ value, label, testid, open, multiline, input = true }: Props) {
  const tipId = useId();

  const tip = useRef<HTMLSpanElement | null>(null);

  // timer which hides the tooltip
  const tipTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [tipText, setTipText] = useState("copied");

  // command which opens the file in the IDE. null: not known yet, error: why the server can't open it
  const [command, setCommand] = useState<{ text: string; error: string | null } | null>(null);

  // "open" as text: the effect below runs again only when its content changes, not on every render
  const target = open ? JSON.stringify(open) : null;

  // line 2: the command the server would run, asked with "dryrun": true - nothing is started
  useEffect(() => {
    setCommand(null);

    // only buttons: the command is shown nowhere, so it is not asked (a table would ask once per row)
    if (target === null || !input) {
      return;
    }

    let current = true;

    api<{ command_text: string }>("POST", "/project/open", { ...JSON.parse(target), dryrun: true })
      .then((json) => current && setCommand({ text: json.command_text, error: null }))
      .catch((e) => current && setCommand({ text: "", error: (e as Error).message }));

    return () => {
      current = false;
    };
  }, [target]);

  // the tooltip with the given text next to the pressed button, hidden after a moment
  function showTip(text: string, button: HTMLButtonElement) {
    setTipText(text);

    const el = tip.current;

    if (!el) {
      return;
    }

    if (tipTimer.current) {
      clearTimeout(tipTimer.current);
    }

    // shown next to another button: closed first, so it is placed again
    if (el.matches(":popover-open")) {
      el.hidePopover();
    }

    // "source" of showPopover() is newer than the types of the DOM
    (el as any).showPopover({ source: button });

    tipTimer.current = setTimeout(
      () => {
        if (el.matches(":popover-open")) {
          el.hidePopover();
        }
      },
      // an error needs time to be read
      text === "copied" || text === "opened" ? 1200 : 6000
    );
  }

  async function copy(text: string, button: HTMLButtonElement) {
    try {
      await navigator.clipboard.writeText(text);

      showTip("copied", button);
    } catch (e) {
      showTip(`can't copy: ${(e as Error).message}`, button);
    }
  }

  // the server runs the command of line 2
  async function openInIde(button: HTMLButtonElement) {
    if (target === null) {
      return;
    }

    try {
      await api("POST", "/project/open", JSON.parse(target));

      showTip("opened", button);
    } catch (e) {
      showTip((e as Error).message, button);
    }
  }

  // the tooltip of the buttons, shown by showTip() next to the pressed one
  const tooltip = (
    <span
      id={tipId}
      ref={tip}
      data-popover
      className="top agents_md_file_line_tip"
      data-testid={`${testid}-tip`}
      {...{ popover: "hint" }}
    >
      {tipText}
    </span>
  );

  // input={false}: only the buttons, in one line
  if (!input) {
    return (
      <span className="agents_md_file_line agents_md_file_line_buttons no-gcp-css">
        <button
          type="button"
          onClick={(e) => copy(value, e.currentTarget)}
          aria-label={`copy ${label}`}
          data-testid={`${testid}-copy`}
        >
          <CopyIcon />
        </button>
        {open && (
          <button
            type="button"
            className="agents_md_file_line_open"
            onClick={(e) => openInIde(e.currentTarget)}
            aria-label={`open ${label} in IDE`}
            data-testid={`${testid}-open`}
          >
            open in IDE
          </button>
        )}
        {tooltip}
      </span>
    );
  }

  return (
    // no-gcp-css: plain inputs and buttons, not gcp-css fields
    <div className="agents_md_file_line no-gcp-css">
      <div className="agents_md_file_line_row">
        {multiline ? (
          <textarea
            readOnly
            value={value}
            rows={1}
            // as wide as its longest line (monospace), not stretched over the whole row: the block takes only the
            // room it needs. Too narrow a parent: it shrinks and the line scrolls
            cols={Math.max(...value.split("\n").map((line) => line.length)) + 1}
            spellCheck={false}
            onFocus={(e) => e.currentTarget.select()}
            data-textareaautoresize={multiline}
            aria-label={label}
            data-testid={testid}
          />
        ) : (
          <input
            type="text"
            readOnly
            value={value}
            onFocus={(e) => e.currentTarget.select()}
            aria-label={label}
            data-testid={testid}
          />
        )}
        <button
          type="button"
          onClick={(e) => copy(value, e.currentTarget)}
          aria-label={`copy ${label}`}
          data-testid={`${testid}-copy`}
        >
          <CopyIcon />
        </button>
      </div>

      {open && (
        <div className="agents_md_file_line_row">
          <input
            type="text"
            readOnly
            value={command ? command.error ?? command.text : "..."}
            className={command?.error ? "invalid" : undefined}
            onFocus={(e) => e.currentTarget.select()}
            aria-label={`command which opens ${label} in IDE`}
            data-testid={`${testid}-command`}
          />
          <button
            type="button"
            onClick={(e) => command?.text && copy(command.text, e.currentTarget)}
            disabled={!command?.text}
            aria-label={`copy command which opens ${label} in IDE`}
            data-testid={`${testid}-command-copy`}
          >
            <CopyIcon />
          </button>
          <button
            type="button"
            className="agents_md_file_line_open"
            onClick={(e) => openInIde(e.currentTarget)}
            disabled={!command?.text}
            aria-label={`open ${label} in IDE`}
            data-testid={`${testid}-open`}
          >
            open in IDE
          </button>
        </div>
      )}

      {tooltip}
    </div>
  );
}
