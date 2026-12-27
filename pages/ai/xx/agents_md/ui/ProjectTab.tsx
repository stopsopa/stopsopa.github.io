/**
 * Tab "Project": one project, the one named in the url (?t=project&project=github.com:owner__repo.git).
 * Opened by a click on the name of a project in the tab "Projects" (ProjectsTab.tsx).
 *
 * Loaded with GET /agents_md/project?name=... on every change of the param (see ../express/ENDPOINTS.md "Projects").
 * Without the param: only a hint to choose a project in "Projects".
 *
 * Column "md file": links. Click puts the file in the url (&md=AGENTS.md) and MdFileEditor.tsx (tabs with the
 * editor of the whole file) is shown under the table. Value of "md" not listed in the project shows nothing.
 * Every md file opened once keeps its editor mounted (hidden while another one is shown): not saved changes
 * survive switching between md files, such a file is marked "● not saved" in the table. Leaving the project or
 * the tab is still locked by every editor with not saved changes (MdFileEditor.tsx).
 *
 * First column: black and white "X" (SyncX.tsx) for an md file NOT in sync with its "snippets" (GET
 * /agents_md/project/sync, cmd "project" of matcher), nothing when in sync, "?" when matcher didn't answer
 * (tooltip: the reason). Loaded with the project and again after every save of the editor (onSnippetsSaved).
 *
 * Button "Edit / add md file": modal of ProjectEditor.tsx (the same as "Edit" in the tab "Projects") - directory of
 * the project and its md files (add / remove). Saved: the table shows the new list.
 *
 * &delete=true: DELETE MODE, opened by "Delete" of the tab "Projects" - the same page used to delete the project: alert on
 * the top, "remove" of snippets writes md files at once, red "Delete" instead of "Save" (ProjectDelete.tsx). No "Edit",
 * no sync flags: md files are emptied of snippets there, so they are never in sync with their lists.
 *
 *   <ProjectTab />
 */
import React, { useEffect, useId, useState } from "react";

import { api } from "./api.ts";

import FileLine from "./FileLine.tsx";

import MdFileEditor from "./MdFileEditor.tsx";

import { ProjectDeleteAlert, ProjectDeleteButton, ProjectDeleteModal, type Remaining } from "./ProjectDelete.tsx";

import ProjectEditor from "./ProjectEditor.tsx";

import { NotCloned, type MdFileSync, type Project } from "./ProjectsTab.tsx";

import SyncX from "./SyncX.tsx";

import { useTabParams } from "./urlState.ts";

import "./ProjectTab.css";

// dark tooltip of the flags of the first column (.agents_md_snippet_sync_hint)
import "./SnippetSync.css";

export default function ProjectTab() {
  // name of the project lives in the url (?project=...)
  const { params, setParam, setParams } = useTabParams();

  const name = params.project;

  const [project, setProject] = useState<Project | null>(null);

  const [loading, setLoading] = useState(false);

  const [error, setError] = useState<string | null>(null);

  // modal with the form of the project (ProjectEditor.tsx) is opened
  const [editing, setEditing] = useState(false);

  // prefix of ids of the tooltips of the flags in the first column (one per md file)
  const syncTipId = useId();

  // sync of md files with their snippets, by md_file. null: not loaded (yet). syncError: matcher didn't answer
  const [sync, setSync] = useState<Record<string, MdFileSync> | null>(null);

  const [syncError, setSyncError] = useState<string | null>(null);

  // false: the directory of the project doesn't exist - the repository is not cloned on this machine
  // ("cloned" of cmd "project" of matcher). null: not known (yet)
  const [cloned, setCloned] = useState<boolean | null>(null);

  // bumped after a save of the editor: sync is loaded again
  const [syncReload, setSyncReload] = useState(0);

  useEffect(() => {
    setSync(null);
    setSyncError(null);
    setCloned(null);

    if (name === "") {
      return;
    }

    // response for a project which is not the current one anymore is ignored
    let current = true;

    api<{ project: { cloned: boolean | null; md_files: MdFileSync[] } }>(
      "GET",
      `/project/sync?name=${encodeURIComponent(name)}`
    )
      .then((json) => {
        if (current) {
          setSync(Object.fromEntries(json.project.md_files.map((row) => [row.md_file, row])));

          setCloned(json.project.cloned);
        }
      })
      .catch((e) => current && setSyncError((e as Error).message));

    return () => {
      current = false;
    };
  }, [name, syncReload]);

  // delete mode (see the top comment)
  const deleting = params.delete_mode;

  // md files which still have text of snippets, null: not known (yet)
  const [remaining, setRemaining] = useState<Remaining | null>(null);

  const [remainingError, setRemainingError] = useState<string | null>(null);

  // bumped after every change of an md file in delete mode: remaining is loaded again
  const [remainingReload, setRemainingReload] = useState(0);

  // modal which asks about the delete
  const [confirming, setConfirming] = useState(false);

  // dry run of the delete: nothing is written, only what stands in the way
  useEffect(() => {
    setRemaining(null);
    setRemainingError(null);

    if (!deleting || name === "") {
      return;
    }

    let current = true;

    api<{ remaining: Remaining }>("DELETE", `/project?name=${encodeURIComponent(name)}&dryrun=true`)
      .then((json) => current && setRemaining(json.remaining))
      .catch((e) => current && setRemainingError((e as Error).message));

    return () => {
      current = false;
    };
  }, [name, deleting, remainingReload]);

  // tooltip of the first column: what is not in sync
  function syncTitle(row: MdFileSync): string {
    // null: the repository of the project is not cloned on this machine, nothing is known about the md file
    if (row.in_sync === null) {
      return `repository is not cloned on this machine - the md file is not there:\n${row.md_file_abs}`;
    }

    const lines: string[] = [];

    if (row.error) {
      lines.push(row.error);
    }

    if (row.missing.length > 0) {
      lines.push(`listed, not in the file: ${row.missing.join(", ")}`);
    }

    if (row.extra.length > 0) {
      lines.push(`in the file, not listed: ${row.extra.join(", ")}`);
    }

    if (row.conflicts?.length > 0) {
      lines.push(`listed, but overlapping each other (choose one): ${row.conflicts.join(", ")}`);
    }

    if (row.stale?.length > 0) {
      lines.push(
        `in the file, but not the same as the snippet: ${row.stale
          .map((s) => `${s.snippet} (${s.similarity}%)`)
          .join(", ")}`
      );
    }

    return lines.join("\n");
  }

  useEffect(() => {
    setProject(null);
    setError(null);

    if (name === "") {
      return;
    }

    // response of a project which is not the current one anymore is ignored
    let current = true;

    setLoading(true);

    api<Project>("GET", `/project?name=${encodeURIComponent(name)}`)
      .then((json) => current && setProject(json))
      .catch((e) => current && setError((e as Error).message))
      .finally(() => current && setLoading(false));

    return () => {
      current = false;
    };
  }, [name]);

  /**
   * Md file opened in the editor under the table: the one from the url (&md=...) when it is a file of this project
   * ("md" can be left from another project), otherwise the first md file of the project - so opening a project
   * shows the editor and the box "Matching snippets" at once. "": project without md files, no editor.
   */
  /**
   * Pointer over the icon next to an md file: popup "Copy | Open link" of <link-popup> ("link-popup" skill) with the
   * absolute path of that md file - "Copy" puts the path in the clipboard.
   *
   * The same way as showConfigLink() of MdFileSnippets.tsx: the element is the one of the page (js/github.js ->
   * js/mobileLinks/link-popup.js, its filter there decides where the popup shows by itself), taken from the DOM -
   * importing the module here would put a second copy of it in the bundle. An absolute path is not an http url,
   * so the popup doesn't find it on its own: it is shown by hand with show().
   *
   *   showPathPopup(e, "/Users/me/Workspace/project/AGENTS.md")
   */
  function showPathPopup(e: React.MouseEvent<HTMLElement>, path: string) {
    const popup = document.querySelector("link-popup") as any;

    if (typeof popup?.show !== "function") {
      return;
    }

    // "hover": the popup hides itself when the pointer leaves the icon and the popup
    popup.show(path, e.currentTarget.getBoundingClientRect(), e.clientX, "hover");
  }

  const md_file = project?.md_files.some((row) => row.md_file === params.md_file)
    ? params.md_file
    : project?.md_files[0]?.md_file ?? "";

  /**
   * Md files opened in the editor since the project was loaded: each keeps its own <MdFileEditor> mounted (hidden
   * when it is not the current one), so content which is not saved is not lost by a click on another md file.
   */
  const [opened, setOpened] = useState<string[]>([]);

  // md files whose editor has not saved changes of the content (onDirty of MdFileEditor.tsx): marked in the table
  const [unsaved, setUnsaved] = useState<Record<string, boolean>>({});

  // another project: its editors are gone
  useEffect(() => {
    setOpened([]);
    setUnsaved({});
  }, [name]);

  useEffect(() => {
    if (md_file !== "") {
      setOpened((current) => (current.includes(md_file) ? current : [...current, md_file]));
    }
  }, [md_file]);

  if (name === "") {
    return <p data-testid="agents-md-project-empty">No project selected - click a project in the tab "Projects".</p>;
  }

  const deleteButton = (
    <ProjectDeleteButton remaining={remaining} error={remainingError} onClick={() => setConfirming(true)} />
  );

  return (
    <div className="agents_md_project" data-testid="agents-md-project">
      {deleting && <ProjectDeleteAlert onLeave={() => setParam("delete_mode", null)} />}

      {deleting && project && (
        <ProjectDeleteModal
          project={project}
          open={confirming}
          onClose={() => setConfirming(false)}
          // the project doesn't exist for the ui anymore: back to the list
          onDeleted={() => setParams({ tab: "projects", project: null, md_file: null, delete_mode: null })}
        />
      )}

      {/* no md files = no editor which would show the button */}
      {deleting && project && project.md_files.length === 0 && (
        <div className="agents_md_md_file">
          <div className="agents_md_md_file_save gcp-css">{deleteButton}</div>
        </div>
      )}

      {/* name of the project and, under it, where it is on the disk: <FileLine> (../CONTEXT.md "Presenting files") */}
      <div className="agents_md_project_head">
        <h3 data-testid="agents-md-project-name">{name}</h3>

        {/*
          absolute directory of the project: the path, a button which copies it, and under it the command which
          opens the project in the IDE + copy + "open in IDE". The IDE opens the directory of the project
          (--folder-uri of the command) with one of its md files in front: the one opened in the editor below,
          otherwise the first one. A project without md files: only the path and copy (the server opens files).
        */}
        {project && (
          <div className="agents_md_project_dir">
            <FileLine
              value={project.project_dir_abs}
              label={`directory of ${project.name}`}
              testid="agents-md-project-dir"
              open={
                project.md_files.length > 0
                  ? {
                      name: project.name,
                      md_file: project.md_files.some((row) => row.md_file === md_file)
                        ? md_file
                        : project.md_files[0].md_file,
                    }
                  : undefined
              }
            />
          </div>
        )}
      </div>

      {loading && <p>Loading...</p>}

      {error && (
        <pre className="agents_md_error" data-testid="agents-md-project-error">
          {error}
        </pre>
      )}

      {project && (
        <>
          <p>
            directory: {project.project_dir}{" "}
            {/* the same modal as "Edit" in the tab "Projects": directory + md files (add / remove) */}
            {!deleting && (
              <button
                type="button"
                className="secondary"
                onClick={() => setEditing(true)}
                data-testid="agents-md-project-edit"
              >
                Edit / add md file
              </button>
            )}
          </p>

          {/*
            repository not cloned on this machine (its directory doesn't exist): the commands which bring it
            exactly where the project expects it, to copy and paste to a terminal
          */}
          {cloned === false && (
            <div className="agents_md_project_clone" data-testid="agents-md-project-not-cloned">
              <p>
                The repository is not cloned on this machine - the directory of the project doesn't exist. To bring it
                there:
              </p>
              <FileLine
                value={[
                  `mkdir -p '${project.project_dir_abs}'`,
                  `cd '${project.project_dir_abs}'`,
                  `git clone '${project.ssh}' .`,
                ].join("\n")}
                label={`commands which clone ${project.name}`}
                testid="agents-md-project-clone"
                multiline="agents-md-project-clone"
              />
            </div>
          )}

          <ProjectEditor
            editing={editing ? project : undefined}
            onClose={() => setEditing(false)}
            onSaved={(saved) => {
              setEditing(false);

              // new list of md files in the table. A removed file opened in the editor: the editor disappears
              setProject(saved);
            }}
          />

          {/* agents_md_table_pretty + agents_md_items: look of the table, agents_md.entry.css */}
          <table className="agents_md_table agents_md_table_pretty" data-testid="agents-md-project-md-files">
            <thead>
              <tr>
                <th aria-label="md file in sync with its snippets"></th>
                <th>md file</th>
                <th>open</th>
                <th>snippets</th>
              </tr>
            </thead>
            <tbody>
              {project.md_files.map((row) => (
                // selected: the md file opened in the editor under the table (style: agents_md.entry.css)
                <tr key={row.md_file} className={row.md_file === md_file ? "selected" : ""}>
                  <td className="sync" data-testid={`agents-md-project-sync-${row.md_file}`}>
                    {/* "X": not in sync. Grey mark: repository not cloned here. "?": matcher didn't answer.
                        Dark tooltip on hover ("popover-react-tooltip" skill, no "title") */}
                    {!deleting && sync?.[row.md_file] && sync[row.md_file].in_sync !== true && (
                      <>
                        <span
                          className="agents_md_sync_flag"
                          tabIndex={0}
                          aria-describedby={`${syncTipId}-${row.md_file}`}
                          {...{
                            popovertarget: `${syncTipId}-${row.md_file}`,
                            popovertargetaction: "show",
                            "data-popover-hover": "",
                          }}
                        >
                          {sync[row.md_file].in_sync === false ? <SyncX /> : <NotCloned />}
                        </span>
                        <span
                          id={`${syncTipId}-${row.md_file}`}
                          data-popover
                          className="right agents_md_snippet_sync_hint"
                          data-testid={`agents-md-project-sync-tip-${row.md_file}`}
                          {...{ popover: "hint" }}
                        >
                          {syncTitle(sync[row.md_file])}
                        </span>
                      </>
                    )}
                    {!deleting && syncError !== null && (
                      <>
                        <span
                          className="agents_md_sync_flag"
                          tabIndex={0}
                          aria-describedby={`${syncTipId}-error-${row.md_file}`}
                          {...{
                            popovertarget: `${syncTipId}-error-${row.md_file}`,
                            popovertargetaction: "show",
                            "data-popover-hover": "",
                          }}
                        >
                          ?
                        </span>
                        <span
                          id={`${syncTipId}-error-${row.md_file}`}
                          data-popover
                          className="right agents_md_snippet_sync_hint"
                          {...{ popover: "hint" }}
                        >
                          {syncError}
                        </span>
                      </>
                    )}
                  </td>
                  <td>
                    {/* opens the file in the editor under the table */}
                    <a
                      href="javascript:;"
                      className={row.md_file === md_file ? "active" : ""}
                      onClick={() => setParam("md_file", row.md_file)}
                      data-testid={`agents-md-project-md-file-${row.md_file}`}
                    >
                      {row.md_file}
                    </a>{" "}
                    {/*
                      Icon on the right of the md file: pointer over it shows the popup "Copy | Open link" of
                      <link-popup> with the absolute path of the md file ("Copy" = the path in the clipboard),
                      see showPathPopup() above. The link itself opens the file with file://, in a new tab.
                      Nothing between the tags on purpose: the icon is the "opens in new tab" one every
                      <a target="_blank"> of the page gets from css.
                    */}
                    <a
                      href={`file://${project.project_dir_abs}/${row.md_file}`}
                      target="_blank"
                      rel="noreferrer"
                      className="agents_md_project_abs_path"
                      aria-label={`absolute path of ${row.md_file}`}
                      onMouseEnter={(e) => showPathPopup(e, `${project.project_dir_abs}/${row.md_file}`)}
                      data-testid={`agents-md-project-md-file-abs-${row.md_file}`}
                    ></a>
                    {/* its editor (can be hidden: another md file is opened) has changes which are not saved */}
                    {unsaved[row.md_file] && (
                      <span
                        className="agents_md_project_unsaved"
                        data-testid={`agents-md-project-unsaved-${row.md_file}`}
                      >
                        ● not saved
                      </span>
                    )}
                    {/* delete mode: where is still something to remove */}
                    {remaining
                      ?.filter((left) => left.md_file === row.md_file)
                      .map((left) => (
                        <span
                          key={left.md_file}
                          className="agents_md_project_unsaved"
                          data-testid={`agents-md-project-remaining-${row.md_file}`}
                        >
                          ● {left.snippets.length} snippet(s) to remove
                        </span>
                      ))}
                  </td>
                  <td>
                    {/* [copy] [open in IDE]: the IDE opens the directory of the project with this md file in front */}
                    <FileLine
                      value={`${project.project_dir_abs}/${row.md_file}`}
                      label={`${row.md_file} of ${project.name}`}
                      testid={`agents-md-project-open-${row.md_file}`}
                      open={{ name: project.name, md_file: row.md_file }}
                      input={false}
                    />
                  </td>
                  <td className="agents_md_items">
                    {row.snippets.map((snippet) => (
                      <div key={snippet}>{snippet}</div>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {/*
            One editor per md file opened so far (opened above), only the one of md_file (file from the url or the
            first one of the project) is visible. The rest stay mounted, hidden: their not saved changes survive
            going to another md file and back, so the links of the table are never locked.
          */}
          {project.md_files
            .filter((row) => row.md_file === md_file || opened.includes(row.md_file))
            .map(({ md_file: file }) => (
              <div
                // delete mode / regular mode: a fresh editor, nothing of one leaks to the other
                key={`${file}-${deleting ? "delete" : "edit"}`}
                style={file === md_file ? undefined : { display: "none" }}
                data-testid={`agents-md-project-editor-${file}`}
              >
                <MdFileEditor
                  name={project.name}
                  md_file={file}
                  deleting={
                    deleting
                      ? {
                          // hidden editors don't need it: one button on the page
                          button: file === md_file ? deleteButton : null,
                          onChanged: () => setRemainingReload((n) => n + 1),
                        }
                      : undefined
                  }
                  onDirty={(dirty) => setUnsaved((current) => ({ ...current, [file]: dirty }))}
                  // "Save" of the editor wrote the list to the json: column "snippets" of the table follows
                  onSnippetsSaved={(snippets) => {
                    setProject(
                      (current) =>
                        current && {
                          ...current,
                          md_files: current.md_files.map((row) => (row.md_file === file ? { ...row, snippets } : row)),
                        }
                    );

                    // md file and its list changed: is it in sync now
                    setSyncReload((n) => n + 1);
                  }}
                />
              </div>
            ))}
        </>
      )}
    </div>
  );
}
