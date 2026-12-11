/**
 * Tab "Projects": list of projects + create / edit / delete (see ../express/ENDPOINTS.md "Projects").
 *
 * A project = git repository (its url normalised to the name of the project, ../lib/projectName.ts),
 * directory where it is checked out (relative to AGENTS_MD_WORKDIR or absolute) and list of its md files
 * (relative to that directory: AGENTS.md, docs/MY_FILE.md). Stored by the server as one json file per project.
 *
 * Create and edit: one modal (/lib/popover/PopoverModal.tsx, "popover-react-modal-dialog" skill) -
 * ProjectEditor.tsx, shared with the tab "Project" (ProjectTab.tsx).
 *   create - git url is typed (ssh or https form), the name it gives is shown live below the field
 *   clone  - create, with the form filled with the data of the cloned project (button "Clone" of a row)
 *   edit   - the name can't be changed, only the directory and md files
 * Create and clone: collision of the name / directory with an existing project blocks saving (ProjectEditor.tsx).
 * "snippets" of every md file are not edited here (yet): sent back as they were received.
 *
 *   <ProjectsTab />
 */
import React, { useEffect, useState } from "react";

import { api } from "./api.ts";

import ProjectEditor from "./ProjectEditor.tsx";

import { useTabParams } from "./urlState.ts";

import "./ProjectsTab.css";

export type MdFile = {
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

export default function ProjectsTab() {
  // link on the name of a project: opens the tab "Project" with this project (?t=project&project=...)
  const { setParams } = useTabParams();

  const [list, setList] = useState<Project[]>([]);

  // invalid json files of projects, reported by the server
  const [errors, setErrors] = useState<string[]>([]);

  const [loading, setLoading] = useState(false);

  const [error, setError] = useState<string | null>(null);

  // modal (ProjectEditor.tsx): undefined = closed, null = new project, project = edit it
  const [editing, setEditing] = useState<Project | null | undefined>(undefined);

  // true: the project in "editing" is not edited but copied - create mode, form filled with its data
  const [clone, setClone] = useState(false);

  // opens the modal: project = null - new, project - edit it, project + copy - new one filled with it
  function open(project: Project | null, copy = false) {
    setClone(copy);

    setEditing(project);
  }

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
                  onClick={() => open(project, true)}
                  title="new project filled with the data of this one"
                  data-testid={`agents-md-projects-clone-${project.name}`}
                >
                  Clone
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

      {/* create / clone / edit of a project */}
      <ProjectEditor
        editing={editing}
        clone={clone}
        onClose={() => setEditing(undefined)}
        onSaved={() => {
          setEditing(undefined);

          load();
        }}
      />
    </div>
  );
}
