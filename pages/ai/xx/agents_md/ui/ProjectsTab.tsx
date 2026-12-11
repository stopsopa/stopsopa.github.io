/**
 * Tab "Projects": list of projects + create / edit / delete (see ../express/ENDPOINTS.md "Projects").
 *
 * A project = git repository (its url normalised to the name of the project, ../lib/projectName.ts),
 * directory where it is checked out (relative to AGENTS_MD_WORKDIR or absolute) and list of its md files
 * (relative to that directory: AGENTS.md, docs/MY_FILE.md). Stored by the server as one json file per project.
 *
 * Create and edit: one modal (/lib/popover/PopoverModal.tsx, "popover-react-modal-dialog" skill).
 *   create - git url is typed (ssh or https form), the name it gives is shown live below the field
 *   edit   - the name can't be changed, only the directory and md files
 * "snippets" of every md file are not edited here (yet): sent back as they were received.
 *
 *   <ProjectsTab />
 */
import React, { useEffect, useId, useState } from "react";

import { Modal } from "../../../../../lib/popover/PopoverModal.tsx";

import { normaliseGitUrl } from "../lib/projectName.ts";

import { api } from "./api.ts";

import { useTabParams } from "./urlState.ts";

import "./ProjectsTab.css";

type MdFile = {
  md_file: string;
  snippets: string[];
};

// response of GET / POST / PUT /agents_md/project
export type Project = {
  name: string;
  ssh: string;
  https: string;
  project_dir: string;
  project_dir_abs: string;
  md_files: MdFile[];
};

// state of the modal. name: null = new project (url is used), string = edited project
type Form = {
  name: string | null;
  url: string;
  project_dir: string;
  md_files: MdFile[];
};

export default function ProjectsTab() {
  const id = useId();

  // link on the name of a project: opens the tab "Project" with this project (?t=project&project=...)
  const { setParams } = useTabParams();

  const [list, setList] = useState<Project[]>([]);

  // invalid json files of projects, reported by the server
  const [errors, setErrors] = useState<string[]>([]);

  const [loading, setLoading] = useState(false);

  const [error, setError] = useState<string | null>(null);

  // null = modal closed
  const [form, setForm] = useState<Form | null>(null);

  const [saving, setSaving] = useState(false);

  const [formError, setFormError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);

    try {
      const json = await api<{ list: Project[]; errors: string[] }>("GET", "/project/list");

      setList(json.list);
      setErrors(json.errors);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  function open(project: Project | null) {
    setFormError(null);

    if (project) {
      setForm({ name: project.name, url: "", project_dir: project.project_dir, md_files: project.md_files });
    } else {
      setForm({ name: null, url: "", project_dir: "", md_files: [] });
    }
  }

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
      if (form.name === null) {
        await api<Project>("POST", "/project", { url: form.url, ...data });
      } else {
        await api<Project>("PUT", "/project", { name: form.name, ...data });
      }

      setForm(null);

      await load();
    } catch (e) {
      setFormError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function remove(project: Project) {
    if (!confirm(`Delete project ${project.name}?\n\nOnly its json file is removed, the repository is not touched.`)) {
      return;
    }

    setError(null);

    try {
      await api("DELETE", `/project?name=${encodeURIComponent(project.name)}`);

      await load();
    } catch (e) {
      setError((e as Error).message);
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
    <div className="agents_md_projects">
      <p>
        Projects: {list.length}.{" "}
        <button type="button" onClick={() => open(null)} data-testid="agents-md-projects-create">
          Create
        </button>{" "}
        <button
          type="button"
          className="secondary"
          onClick={load}
          disabled={loading}
          data-testid="agents-md-projects-refresh"
        >
          {loading ? "Loading..." : "Refresh"}
        </button>
      </p>

      {error && (
        <pre className="agents_md_error" data-testid="agents-md-projects-error">
          {error}
        </pre>
      )}

      {errors.length > 0 && (
        <pre className="agents_md_error" data-testid="agents-md-projects-errors">
          {errors.join("\n")}
        </pre>
      )}

      <table className="agents_md_table" data-testid="agents-md-projects-list">
        <thead>
          <tr>
            <th>project</th>
            <th>directory</th>
            <th>md files</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {list.map((project) => (
            <tr key={project.name} data-testid={`agents-md-projects-row-${project.name}`}>
              <td title={`${project.ssh}\n${project.https}`}>
                {/* link to the tab "Project" of this project (?t=project&project=...) */}
                <a
                  href={`?t=project&project=${encodeURIComponent(project.name)}`}
                  onClick={(e) => {
                    // plain click: only our params change, the rest of the url stays. CMD / CTRL + click: new browser tab
                    if (!e.metaKey && !e.ctrlKey) {
                      e.preventDefault();

                      setParams({ tab: "project", project: project.name });
                    }
                  }}
                  data-testid={`agents-md-projects-link-${project.name}`}
                  data-no-link-popup=""
                >
                  {project.name}
                </a>
              </td>
              <td title={project.project_dir_abs}>{project.project_dir}</td>
              <td>
                {project.md_files.map((row) => (
                  <div key={row.md_file}>{row.md_file}</div>
                ))}
              </td>
              <td className="actions">
                <button
                  type="button"
                  className="secondary"
                  onClick={() => open(project)}
                  data-testid={`agents-md-projects-edit-${project.name}`}
                >
                  Edit
                </button>{" "}
                <button
                  type="button"
                  className="secondary"
                  onClick={() => remove(project)}
                  data-testid={`agents-md-projects-delete-${project.name}`}
                >
                  Delete
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <Modal
        open={form !== null}
        onClose={() => setForm(null)}
        header={form?.name == null ? "New project" : `Project ${form.name}`}
        width="700px"
        animation="fade"
        className="gcp-css"
        data-testid="agents-md-projects-modal"
        footer={
          <>
            <button
              type="button"
              className="secondary"
              onClick={() => setForm(null)}
              disabled={saving}
              data-testid="agents-md-projects-cancel"
            >
              Cancel
            </button>
            <button type="button" onClick={save} disabled={saving} data-testid="agents-md-projects-save">
              {saving ? "Saving..." : "Save"}
            </button>
          </>
        }
      >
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
                  {nameError === "" &&
                    name === "" &&
                    "git@github.com:owner/repo.git or https://github.com/owner/repo.git"}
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
    </div>
  );
}
