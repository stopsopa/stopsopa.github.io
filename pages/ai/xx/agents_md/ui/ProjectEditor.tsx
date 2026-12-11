/**
 * Modal with the form of a project: create and edit (see ../express/ENDPOINTS.md "Projects").
 * Shared by the tab "Projects" (ProjectsTab.tsx: "Create", "Edit" of a row) and the tab "Project"
 * (ProjectTab.tsx: "Edit" - the way to add / remove md files of the opened project).
 *
 *   // undefined = closed, null = new project, project = edit it
 *   const [editing, setEditing] = useState<Project | null | undefined>(undefined);
 *
 *   <ProjectEditor
 *     editing={editing}
 *     onClose={() => setEditing(undefined)}
 *     onSaved={(project) => { setEditing(undefined); ... }}   // response of POST / PUT /agents_md/project
 *   />
 *
 *   create - git url is typed (ssh or https form), the name it gives is shown live below the field
 *   edit   - the name can't be changed, only the directory and md files
 * "snippets" of every md file are not edited here: sent back as they were received
 * (they are saved by the editor of an md file, MdFileEditor.tsx).
 *
 * Modal: /lib/popover/PopoverModal.tsx ("popover-react-modal-dialog" skill).
 */
import React, { useEffect, useId, useState } from "react";

import { Modal } from "../../../../../lib/popover/PopoverModal.tsx";

import { normaliseGitUrl } from "../lib/projectName.ts";

import { api } from "./api.ts";

import type { MdFile, Project } from "./ProjectsTab.tsx";

// styles of the form (.agents_md_projects_form)
import "./ProjectsTab.css";

// state of the modal. name: null = new project (url is used), string = edited project
type Form = {
  name: string | null;
  url: string;
  project_dir: string;
  md_files: MdFile[];
};

type Props = {
  // undefined = closed, null = new project, project = edit it
  editing: Project | null | undefined;
  onClose: () => void;
  // saved: the project as the server returned it
  onSaved: (project: Project) => void;
};

export default function ProjectEditor({ editing, onClose, onSaved }: Props) {
  const id = useId();

  // null = modal closed
  const [form, setForm] = useState<Form | null>(null);

  const [saving, setSaving] = useState(false);

  const [formError, setFormError] = useState<string | null>(null);

  /**
   * Opened / closed. Edit: the form doesn't start from the given project but from the project loaded again
   * (GET /agents_md/project) - the one of the caller can be old (tabs stay mounted), and "snippets" of md files are
   * sent back as received: old ones would overwrite snippets saved in the meantime by the editor of an md file.
   */
  useEffect(() => {
    setFormError(null);

    setForm(editing === null ? { name: null, url: "", project_dir: "", md_files: [] } : null);

    if (editing) {
      // closed / another project before the response: ignored
      let current = true;

      api<Project>("GET", `/project?name=${encodeURIComponent(editing.name)}`)
        .then(
          (fresh) =>
            current &&
            setForm({ name: fresh.name, url: "", project_dir: fresh.project_dir, md_files: fresh.md_files })
        )
        .catch((e) => current && setFormError((e as Error).message));

      return () => {
        current = false;
      };
    }
  }, [editing]);

  // one md file of the form changed / removed (md_file: null)
  function setMdFile(index: number, md_file: string | null) {
    setForm(
      (current) =>
        current && {
          ...current,
          md_files:
            md_file === null
              ? current.md_files.filter((_, i) => i !== index)
              : current.md_files.map((row, i) => (i === index ? { ...row, md_file } : row)),
        }
    );
  }

  async function save() {
    if (form === null) {
      return;
    }

    setSaving(true);
    setFormError(null);

    const data = { project_dir: form.project_dir, md_files: form.md_files };

    try {
      const project =
        form.name === null
          ? await api<Project>("POST", "/project", { url: form.url, ...data })
          : await api<Project>("PUT", "/project", { name: form.name, ...data });

      onSaved(project);
    } catch (e) {
      setFormError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  // create: name the typed url gives, shown live
  let name = "";
  let nameError = "";

  if (form !== null && form.name === null && form.url.trim() !== "") {
    try {
      name = normaliseGitUrl(form.url);
    } catch (e) {
      nameError = (e as Error).message;
    }
  }

  return (
    <Modal
      open={editing !== undefined}
      onClose={onClose}
      header={editing ? `Project ${editing.name}` : "New project"}
      width="700px"
      animation="fade"
      className="gcp-css"
      data-testid="agents-md-projects-modal"
      footer={
        <>
          <button
            type="button"
            className="secondary"
            onClick={onClose}
            disabled={saving}
            data-testid="agents-md-projects-cancel"
          >
            Cancel
          </button>
          <button type="button" onClick={save} disabled={saving || form === null} data-testid="agents-md-projects-save">
            {saving ? "Saving..." : "Save"}
          </button>
        </>
      }
    >
      {/* edit: the project is being loaded again, or that failed */}
      {form === null && formError && (
        <pre className="agents_md_error" data-testid="agents-md-projects-form-error">
          {formError}
        </pre>
      )}

      {form !== null && (
        <div className="agents_md_projects_form">
          {form.name === null && (
            <>
              {/* gcp-css: control first, label directly after it, placeholder must not be empty */}
              <div className="input-wrapper">
                <input
                  type="text"
                  id={`${id}-url`}
                  value={form.url}
                  onChange={(e) => setForm({ ...form, url: e.target.value })}
                  placeholder=" "
                  disabled={saving}
                  data-testid="agents-md-projects-url"
                />
                <label htmlFor={`${id}-url`}>git url (ssh or https)</label>
              </div>
              <p className="hint" data-testid="agents-md-projects-name">
                {nameError !== "" && <span className="invalid">{nameError}</span>}
                {name !== "" && <>project: {name}</>}
                {nameError === "" && name === "" && "git@github.com:owner/repo.git or https://github.com/owner/repo.git"}
              </p>
            </>
          )}

          <div className="input-wrapper">
            <input
              type="text"
              id={`${id}-dir`}
              value={form.project_dir}
              onChange={(e) => setForm({ ...form, project_dir: e.target.value })}
              placeholder=" "
              disabled={saving}
              data-testid="agents-md-projects-dir"
            />
            <label htmlFor={`${id}-dir`}>directory of the project</label>
          </div>
          <p className="hint">relative to AGENTS_MD_WORKDIR or absolute path</p>

          <h4>md files</h4>
          <p className="hint">relative to the directory of the project: AGENTS.md, docs/MY_FILE.md</p>

          {form.md_files.map((row, index) => (
            <div className="md_file" key={index}>
              <div className="input-wrapper">
                <input
                  type="text"
                  id={`${id}-md-${index}`}
                  value={row.md_file}
                  onChange={(e) => setMdFile(index, e.target.value)}
                  placeholder=" "
                  disabled={saving}
                  data-testid={`agents-md-projects-md-file-${index}`}
                />
                <label htmlFor={`${id}-md-${index}`}>md file</label>
              </div>
              <button
                type="button"
                className="secondary"
                onClick={() => setMdFile(index, null)}
                disabled={saving}
                data-testid={`agents-md-projects-md-file-remove-${index}`}
              >
                Remove
              </button>
            </div>
          ))}

          <button
            type="button"
            className="secondary"
            onClick={() => setForm({ ...form, md_files: [...form.md_files, { md_file: "", snippets: [] }] })}
            disabled={saving}
            data-testid="agents-md-projects-md-file-add"
          >
            Add md file
          </button>

          {formError && (
            <pre className="agents_md_error" data-testid="agents-md-projects-form-error">
              {formError}
            </pre>
          )}
        </div>
      )}
    </Modal>
  );
}
