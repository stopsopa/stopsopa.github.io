/**
 * Tab "Project": one project, the one named in the url (?t=project&project=github.com:owner__repo.git).
 * Opened by a click on the name of a project in the tab "Projects" (ProjectsTab.tsx).
 *
 * Loaded with GET /agents_md/project?name=... on every change of the param (see ../express/ENDPOINTS.md "Projects").
 * Without the param: only a hint to choose a project in "Projects".
 *
 * Column "md file": links. Click puts the file in the url (&md=AGENTS.md) and MdFileEditor.tsx (tabs with the
 * editor of the whole file) is shown under the table. Value of "md" not listed in the project shows nothing.
 *
 * Button "Edit / add md file": modal of ProjectEditor.tsx (the same as "Edit" in the tab "Projects") - directory of
 * the project and its md files (add / remove). Saved: the table shows the new list.
 *
 *   <ProjectTab />
 */
import React, { useEffect, useState } from "react";

import { api } from "./api.ts";

import MdFileEditor from "./MdFileEditor.tsx";

import ProjectEditor from "./ProjectEditor.tsx";

import type { Project } from "./ProjectsTab.tsx";

import { useTabParams } from "./urlState.ts";

import "./ProjectTab.css";

export default function ProjectTab() {
  // name of the project lives in the url (?project=...)
  const { params, setParam } = useTabParams();

  const name = params.project;

  const [project, setProject] = useState<Project | null>(null);

  const [loading, setLoading] = useState(false);

  const [error, setError] = useState<string | null>(null);

  // modal with the form of the project (ProjectEditor.tsx) is opened
  const [editing, setEditing] = useState(false);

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

  if (name === "") {
    return <p data-testid="agents-md-project-empty">No project selected - click a project in the tab "Projects".</p>;
  }

  return (
    <div className="agents_md_project" data-testid="agents-md-project">
      <h3 data-testid="agents-md-project-name">{name}</h3>

      {loading && <p>Loading...</p>}

      {error && (
        <pre className="agents_md_error" data-testid="agents-md-project-error">
          {error}
        </pre>
      )}

      {project && (
        <>
          <p title={project.project_dir_abs}>
            directory: {project.project_dir}{" "}
            {/* the same modal as "Edit" in the tab "Projects": directory + md files (add / remove) */}
            <button
              type="button"
              className="secondary"
              onClick={() => setEditing(true)}
              data-testid="agents-md-project-edit"
            >
              Edit / add md file
            </button>
          </p>

          <ProjectEditor
            editing={editing ? project : undefined}
            onClose={() => setEditing(false)}
            onSaved={(saved) => {
              setEditing(false);

              // new list of md files in the table. A removed file opened in the editor: the editor disappears
              setProject(saved);
            }}
          />

          <table className="agents_md_table" data-testid="agents-md-project-md-files">
            <thead>
              <tr>
                <th>md file</th>
                <th>snippets</th>
              </tr>
            </thead>
            <tbody>
              {project.md_files.map((row) => (
                // selected: the md file opened in the editor under the table (style: agents_md.entry.css)
                <tr key={row.md_file} className={row.md_file === params.md_file ? "selected" : ""}>
                  <td>
                    {/* opens the file in the editor under the table */}
                    <a
                      href="javascript:;"
                      className={row.md_file === params.md_file ? "active" : ""}
                      onClick={() => setParam("md_file", row.md_file)}
                      data-testid={`agents-md-project-md-file-${row.md_file}`}
                    >
                      {row.md_file}
                    </a>
                  </td>
                  <td>
                    {row.snippets.map((snippet) => (
                      <div key={snippet}>{snippet}</div>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {/* only a file of this project: "md" in the url can be left from another project */}
          {project.md_files.some((row) => row.md_file === params.md_file) && (
            <MdFileEditor
              name={project.name}
              md_file={params.md_file}
              // "Save" of the editor wrote the list to the json: column "snippets" of the table follows
              onSnippetsSaved={(snippets) =>
                setProject(
                  (current) =>
                    current && {
                      ...current,
                      md_files: current.md_files.map((row) =>
                        row.md_file === params.md_file ? { ...row, snippets } : row
                      ),
                    }
                )
              }
            />
          )}
        </>
      )}
    </div>
  );
}
