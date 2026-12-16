/**
 * Parts of the DELETE MODE of the tab "Project" (ProjectTab.tsx, ?t=project&project=...&delete=true), opened by "Delete"
 * of a row of the tab "Projects".
 *
 * Why a mode and not one click: deleting a project also means taking the text of its snippets out of its md files, and
 * that has to be seen and done snippet by snippet. The project itself is never really removed: its json file stays in
 * AGENTS_MD_STORAGE/projects with "deleted": true and with the lists of snippets, so it can be restored and its md
 * files filled again from those lists (../cli/new_project.sh, or the form "New project").
 *
 *   1. <ProjectDeleteAlert>   above the page: this is not the regular page of the project, what to do here
 *   2. the box "Matching snippets": "remove" cuts the text out of the md file on the disk at once, the snippet stays
 *      on the list in the json (PUT /agents_md/project/md_file?delete=true)
 *   3. <ProjectDeleteButton>  in the place of "Save", disabled (tooltip: why) while text of any snippet is left
 *   4. <ProjectDeleteModal>   what is going to happen, the only place which deletes (DELETE /agents_md/project)
 *
 * "remaining" comes from the server (DELETE /agents_md/project?dryrun=true, loaded by ProjectTab.tsx) - the same check the
 * real delete does, for all md files of the project, not only the opened one.
 *
 *   <ProjectDeleteButton remaining={remaining} error={error} onClick={() => setConfirming(true)} />
 *   <ProjectDeleteModal project={project} open={confirming} onClose={...} onDeleted={...} />
 */
import React, { useId, useState } from "react";

import { Modal } from "../../../../../lib/popover/PopoverModal.tsx";

import { api } from "./api.ts";

import type { Project } from "./ProjectsTab.tsx";

import "./ProjectDelete.css";

// dark tooltip (.agents_md_snippet_sync_hint)
import "./SnippetSync.css";

// md files which still have text of snippets: "remaining" of DELETE /agents_md/project
export type Remaining = { md_file: string; snippets: string[] }[];

export function ProjectDeleteAlert({ onLeave }: { onLeave: () => void }) {
  return (
    <>
      {/* "alert-webcomponent" skill, loaded in index.html. createElement: no need to teach typescript the tag */}
      {React.createElement(
        "alert-box",
        { type: "caution", alert: "Delete mode", "data-testid": "agents-md-project-delete-alert" },
        <p>
          This is not the regular page of the project: it is opened to <b>delete</b> the project. There is no "Save" here
          and the editor is read only.
        </p>,
        <ul>
          <li>
            First "remove" every snippet in the box "Matching snippets", in every md file. Its text is cut out of the md
            file <b>on the disk at once</b>. Lines which belong to no snippet stay.
          </li>
          <li>The list of snippets of the project is kept, so the project can be restored later.</li>
          <li>When no text of any snippet is left, the red button "Delete" (right bottom corner) becomes active.</li>
        </ul>,
        <button
          type="button"
          className="secondary"
          onClick={onLeave}
          data-testid="agents-md-project-delete-leave"
        >
          Leave delete mode
        </button>
      )}
    </>
  );
}

type ButtonProps = {
  // null: not known (yet)
  remaining: Remaining | null;
  // why it is not known
  error: string | null;
  onClick: () => void;
};

export function ProjectDeleteButton({ remaining, error, onClick }: ButtonProps) {
  const tipId = useId();

  const active = remaining !== null && remaining.length === 0 && error === null;

  function reason(): string {
    if (error !== null) {
      return `can't check md files of the project: ${error}`;
    }

    if (remaining === null) {
      return "checking md files of the project ...";
    }

    return [
      "The project can't be deleted yet: text of snippets is still in its md files.",
      'Press "remove" of each of them in the box "Matching snippets":',
      ...remaining.map((row) => `${row.md_file}: ${row.snippets.join(", ")}`),
    ].join("\n");
  }

  return (
    <>
      {/* the tooltip is on the wrapper: a disabled button gets no events of the pointer */}
      <span
        className="agents_md_project_delete_button"
        {...(active
          ? {}
          : {
              tabIndex: 0,
              "aria-describedby": tipId,
              popovertarget: tipId,
              popovertargetaction: "show" as const,
              "data-popover-hover": "",
            })}
      >
        <button type="button" disabled={!active} onClick={onClick} data-testid="agents-md-project-delete">
          Delete
        </button>
      </span>
      <span
        id={tipId}
        data-popover
        className="top-right agents_md_snippet_sync_hint"
        data-testid="agents-md-project-delete-tip"
        {...{ popover: "hint" }}
      >
        {active ? "" : reason()}
      </span>
    </>
  );
}

type ModalProps = {
  project: Project;
  open: boolean;
  onClose: () => void;
  onDeleted: () => void;
};

export function ProjectDeleteModal({ project, open, onClose, onDeleted }: ModalProps) {
  const [deleting, setDeleting] = useState(false);

  const [error, setError] = useState<string | null>(null);

  function close() {
    setError(null);

    onClose();
  }

  async function remove() {
    setDeleting(true);
    setError(null);

    try {
      await api("DELETE", `/project?name=${encodeURIComponent(project.name)}`);

      onDeleted();
    } catch (e) {
      // also 409: text of a snippet came back to an md file in the meantime
      setError((e as Error).message);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={close}
      header="Delete the project?"
      width="640px"
      animation="fade"
      className="gcp-css"
      data-testid="agents-md-project-delete-modal"
      footer={
        <>
          <button
            type="button"
            className="secondary"
            autoFocus
            onClick={close}
            disabled={deleting}
            data-testid="agents-md-project-delete-no"
          >
            Cancel
          </button>
          <span className="agents_md_project_delete_button">
            <button type="button" onClick={remove} disabled={deleting} data-testid="agents-md-project-delete-yes">
              {deleting ? "Deleting..." : "Delete"}
            </button>
          </span>
        </>
      }
    >
      <p>
        <b>{project.name}</b> - what will happen:
      </p>
      <ul>
        <li>
          its json file is <b>not</b> removed from the storage, it is only marked with <code>"deleted": true</code>
        </li>
        <li>the lists of snippets of its md files stay in that json file</li>
        <li>matcher forgets the project and skips its json file from now on, also after a restart</li>
        <li>it is not listed in the tab "Projects" and not counted in "in sync" of snippets anymore</li>
        <li>
          the repository <code>{project.project_dir_abs}</code> and what is left in its md files are not touched
        </li>
        <li>
          to bring it back: <code>ai agents_md -- new_project</code> in the directory of the repository, or "New Project"
          with the same git url. Then "insert" puts the snippets from the kept lists back to the md files
        </li>
      </ul>
      {error && (
        <pre className="agents_md_error" data-testid="agents-md-project-delete-error">
          {error}
        </pre>
      )}
    </Modal>
  );
}
