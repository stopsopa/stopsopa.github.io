/**
 * Modal ("popover-react-modal-dialog" skill) which deletes a snippet from the library - and from the projects
 * which use it. Opened by "delete" of a row of the tab "Snippets" (SearchTab.tsx), it is also the confirmation.
 * Design: ../CHANGE_SNIPPET_CONTENT.md "Delete of a snippet", endpoint: ../express/ENDPOINTS.md "DELETE".
 *
 *   <SnippetDelete
 *     file={removing}                    // path of the snippet, null: closed
 *     onClose={() => setRemoving(null)}
 *     onDeleted={(file) => reload()}     // the snippet is gone (the modal may still be opened with the result)
 *   />
 *
 * Steps:
 *   1. opened: DRY RUN (DELETE /agents_md/snippet?propagate=dryrun) - nothing is written. Shown:
 *        - list of projects which list the snippet, each a link to the tab "Project" (another browser tab)
 *        - what would happen with each of their md files (<SnippetPropagate>, the same list the save of a
 *          changed snippet shows): body of the snippet removed / md file left for update.sh of the report
 *      "Refresh" sends the dry run again and shows the new answer in the same modal (after projects were fixed
 *      in the other browser tabs).
 *   2. "Delete" - the real run (propagate=true): body removed from md files, report with update.sh written (it
 *      removes the snippet later from md files which could not be cleaned now), snippet taken off "snippets" of
 *      projects, file of the snippet removed.
 *        - md files were involved: the list of what really happened + the report stay in the modal until "Close"
 *        - nothing listed the snippet: the modal is closed at once
 */
import React, { useEffect, useState } from "react";

import { Modal } from "../../../../../lib/popover/PopoverModal.tsx";

import { api, type DeleteResponse } from "./api.ts";

import SnippetPropagate from "./SnippetPropagate.tsx";

import "./SnippetDelete.css";

type Props = {
  // path of the snippet to delete, null: the modal is closed
  file: string | null;
  onClose: () => void;
  // called when the snippet was really deleted
  onDeleted: (file: string) => void;
};

export default function SnippetDelete({ file, onClose, onDeleted }: Props) {
  // answer of the dry run: who uses the snippet, what the delete would do
  const [plan, setPlan] = useState<DeleteResponse | null>(null);

  // answer of the real run
  const [done, setDone] = useState<DeleteResponse | null>(null);

  const [busy, setBusy] = useState(false);

  const [error, setError] = useState<string | null>(null);

  // the dry run: on open and with "Refresh". Nothing is written, safe to repeat
  async function check(file: string) {
    setBusy(true);
    setError(null);

    try {
      setPlan(await api<DeleteResponse>("DELETE", `/snippet?file=${encodeURIComponent(file)}&propagate=dryrun`));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    setPlan(null);
    setDone(null);
    setError(null);

    if (file !== null) {
      check(file);
    }
  }, [file]);

  // the real run
  async function remove() {
    if (file === null) {
      return;
    }

    setBusy(true);
    setError(null);

    try {
      const json = await api<DeleteResponse>("DELETE", `/snippet?file=${encodeURIComponent(file)}&propagate=true`);

      onDeleted(file);

      if (json.md_files.length > 0 || json.errors.length > 0 || json.projects.some((project) => project.error)) {
        setDone(json);
      } else {
        onClose();
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const data = done ?? plan;

  // md files which will be cleaned by "Delete"
  const count = plan?.md_files.filter((row) => row.result === "replaced").length ?? 0;

  return (
    <Modal
      open={file !== null}
      onClose={onClose}
      header={`Delete snippet: ${file ?? ""}`}
      width="900px"
      lightDismiss={false}
      animation="fade"
      {...{ class: "gcp-css" }}
      data-testid="agents-md-snippet-delete"
      footer={
        done !== null ? (
          <button type="button" onClick={onClose} data-testid="agents-md-snippet-delete-close">
            Close
          </button>
        ) : (
          <>
            <button type="button" className="secondary" onClick={onClose} data-testid="agents-md-snippet-delete-cancel">
              Cancel
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => file !== null && check(file)}
              disabled={busy}
              data-testid="agents-md-snippet-delete-refresh"
            >
              Refresh
            </button>
            <button
              type="button"
              onClick={remove}
              disabled={busy || plan === null}
              data-testid="agents-md-snippet-delete-yes"
            >
              {busy && plan !== null
                ? "Working..."
                : count > 0
                  ? `Delete snippet and remove it from ${count} md file(s)`
                  : "Delete snippet"}
            </button>
          </>
        )
      }
    >
      <div className="agents_md_snippet_delete">
        {error && (
          <pre className="agents_md_error" data-testid="agents-md-snippet-delete-error">
            {error}
          </pre>
        )}

        {data === null && !error && <p data-testid="agents-md-snippet-delete-loading">checking projects...</p>}

        {data !== null && (
          <>
            {done === null ? (
              data.projects.length > 0 ? (
                <p data-testid="agents-md-snippet-delete-used">
                  <b>
                    {data.projects.length} project(s) use this snippet.
                  </b>{" "}
                  Nothing is deleted yet. "Delete" removes the body of the snippet from their md files, takes the
                  snippet off their lists and removes it from the library.
                </p>
              ) : (
                <p data-testid="agents-md-snippet-delete-unused">
                  No project uses this snippet. "Delete" removes it from the library.
                </p>
              )
            ) : (
              <p data-testid="agents-md-snippet-delete-done">
                <b>Snippet deleted.</b> It was taken off the lists of these projects:
              </p>
            )}

            {/* projects which list the snippet: links to the tab "Project", each in another browser tab */}
            {data.projects.length > 0 && (
              <ul className="agents_md_snippet_delete_projects" data-testid="agents-md-snippet-delete-projects">
                {data.projects.map((project) => (
                  <li key={project.name}>
                    <a
                      href={`?t=project&project=${encodeURIComponent(project.name)}`}
                      target="_blank"
                      rel="noreferrer"
                      data-testid={`agents-md-snippet-delete-project-${project.name}`}
                      data-no-link-popup=""
                    >
                      {project.name}
                    </a>
                    {project.md_files && project.md_files.length > 0 && <span>{project.md_files.join(", ")}</span>}
                    {project.project_dir_abs && <span>{project.project_dir_abs}</span>}
                    {project.error && <span className="error">{project.error}</span>}
                  </li>
                ))}
              </ul>
            )}

            {/* what happens / happened with every md file which lists the snippet + the report */}
            {(data.md_files.length > 0 || data.errors.length > 0) && <SnippetPropagate data={data} />}
          </>
        )}
      </div>
    </Modal>
  );
}
