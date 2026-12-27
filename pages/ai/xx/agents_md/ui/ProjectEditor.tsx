/**
 * Modal with the form of a project: create and edit (see ../express/ENDPOINTS.md "Projects").
 * Shared by the tab "Projects" (ProjectsTab.tsx: "New Project", "Edit" of a row) and the tab "Project"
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
 *   // new project with the form filled in (not saved until "Create project" is pressed)
 *   <ProjectEditor editing={null} initial={{ url: "git@github.com:owner/repo.git", project_dir: "repo", md_files: ["AGENTS.md"] }} ... />
 *
 *   // clone: CREATE mode (POST), only the form starts filled with that project - its git url, directory,
 *   // md files and their snippets (the whole json of the project)
 *   <ProjectEditor editing={project} clone onClose={...} onSaved={...} />
 *
 * One form for everything of a project, with the same fields in every mode: git url, directory, md files.
 * Clone is not a special case: it is create with the fields filled in.
 *
 *   new    (editing={null})           CREATE: empty form, or filled with "initial" (git url, directory, md files) -
 *                                     ProjectsTab.tsx gives values of the url built by ../cli/new_project.sh
 *   clone  (editing={project} clone)  CREATE: form filled with that project. Its name and directory are taken
 *                                     (by the project it was copied from), so both fields start in the error state
 *                                     and have to be changed before saving. "snippets" of every md file are
 *                                     saved with the new project as they were cloned
 *   edit   (editing={project})        EDIT: form filled with that project, the git url (= its name) is shown
 *                                     but disabled - it can't be changed
 *
 * The mode is visible all the time: badge CREATE (green) / EDIT (orange) in the header and the label of the button
 * ("Create project" / "Save changes").
 *
 * Creating (new and clone) can never overwrite an existing project, on two levels:
 *   - it always sends POST - the api only creates, existing name is refused (409). Only edit sends PUT.
 *   - before that, collisions with existing projects (GET /agents_md/project/list, loaded on every opening)
 *     are shown under the fields and the save button is disabled:
 *       - git url: gives a name of an existing project (create only)
 *       - directory of the project: used by another project (every mode; compared with its "project_dir" and
 *         "project_dir_abs", trailing "/" ignored)
 *
 * Git url of a DELETED project (its json file is kept with "deleted": true, ProjectDelete.tsx), create only: a popover next
 * to the field suggests to use its data. "Yes" fills the form with it (directory, command, md files with snippets) and
 * saving sends "restore": true, so the server replaces that file and the flag is gone. Until then the save button
 * is disabled: a project created from scratch would overwrite the kept lists of snippets. The popover dismissed:
 * the same button is under the field.
 *
 * Command to open a file in an IDE ("open_command" of the project, ../express/lib/openCommand.ts): textarea, as
 * the command would be typed in a terminal. It has to contain $ABSOLUTE_PATH_TO_FILE, $LINE and $COLUMN - checked
 * live while typing: the missing ones are named under the field and the save button is disabled until all three
 * are there. Starts with: new project - "open_in_ide_command" of ../config.json (config.ts), edit / clone - the
 * command of that project (which is the same default for a project saved before this field existed).
 * Executed by POST /agents_md/project/open (button "open in IDE", e.g. SnippetPropagate.tsx).
 *
 * Md files: every one has its path and its "snippets" (textarea, one path per line) - visible and editable in
 * every mode. A new form starts with one empty md file, rows left completely empty are not sent.
 * (The same list of snippets is saved also by the editor of an md file, MdFileEditor.tsx.)
 *
 * Create (new and clone) has one more field, the first one: "copy md files and snippets from project" - single
 * select with search (SnippetNameSelect.tsx, "composite-select-react" skill) of existing projects. A pick copies
 * md files with their lists of snippets and the command to open a file from that project into the form. The git
 * url and the directory are not touched: they belong to the new project. Nothing is saved until "Create project".
 *
 * Modal: /lib/popover/PopoverModal.tsx ("popover-react-modal-dialog" skill).
 */
import React, { useEffect, useId, useMemo, useRef, useState } from "react";

import { Modal } from "../../../../../lib/popover/PopoverModal.tsx";

import { normaliseGitUrl } from "../lib/projectName.ts";

import { api } from "./api.ts";

import { loadConfig } from "./config.ts";

import SnippetNameSelect from "./SnippetNameSelect.tsx";

import type { MdFile, Project } from "./ProjectsTab.tsx";

// "textarea-resize" skill: height of <textarea data-textareaautoresize> follows its content
import "../../../../../skills_search_other_too/textarea-resize/textareaResize.ts";

// styles of the form (.agents_md_projects_form)
import "./ProjectsTab.css";

// badge of the mode in the header (.agents_md_mode), the same as in the form of a snippet
import "./SnippetEditor.css";

// "dir/sub/ " -> "dir/sub": the form of a directory used to compare two of them
const normaliseDir = (dir: string) => dir.trim().replace(/\/+$/, "");

// state of the modal. name: null = create (new or clone, url is used), string = edited project
type Form = {
  name: string | null;
  url: string;
  project_dir: string;
  // command which opens a file in an IDE, as typed
  open_command: string;
  md_files: FormMdFile[];
};

// placeholders every command to open a file in an IDE has to have (the same list as ../express/lib/openCommand.ts)
const REQUIRED_PLACEHOLDERS = ["$ABSOLUTE_PATH_TO_FILE", "$LINE", "$COLUMN"];

// one md file of the form. snippets: text of the textarea as typed, one path per line (toSnippets() makes the list)
type FormMdFile = {
  md_file: string;
  snippets: string;
};

// the form always has at least this: one empty md file, so every mode shows the same fields
const EMPTY_MD_FILE: FormMdFile = { md_file: "", snippets: "" };

const toFormMdFiles = (md_files: MdFile[]): FormMdFile[] =>
  md_files.length > 0
    ? md_files.map((row) => ({ md_file: row.md_file, snippets: row.snippets.join("\n") }))
    : [EMPTY_MD_FILE];

// "css/a.md\n node/b.md, css/a.md" -> ["css/a.md", "node/b.md"]
const toSnippets = (text: string) => [...new Set(text.split(/[\s,]+/).filter((path) => path !== ""))];

// values a new form starts with (see "initial" of Props)
export type InitialProject = {
  url: string;
  project_dir: string;
  // paths of md files, [] = the form starts without md files (one empty row, as always)
  md_files: string[];
};

type Props = {
  // undefined = closed, null = new project, project = edit it
  editing: Project | null | undefined;
  // only for a new project (editing={null}): the form starts filled with these instead of empty
  initial?: InitialProject;
  // true + project in "editing": not edit but create, the form only starts filled with that project
  clone?: boolean;
  onClose: () => void;
  // saved: the project as the server returned it
  onSaved: (project: Project) => void;
};

export default function ProjectEditor({ editing, initial, clone = false, onClose, onSaved }: Props) {
  const id = useId();

  // null = modal closed
  const [form, setForm] = useState<Form | null>(null);

  // all projects, loaded on every opening: to detect collisions when creating
  const [existing, setExisting] = useState<Project[]>([]);

  // create only: project picked in "copy md files and snippets from project", "" = none
  const [copyFrom, setCopyFrom] = useState("");

  // options of that select (the same array between renders)
  const existingNames = useMemo(() => existing.map((project) => project.name), [existing]);

  // a pick: md files + their snippets + command of that project go to the form, url and directory stay
  function copy(name: string) {
    const project = existing.find((project) => project.name === name);

    if (!project || form === null) {
      return;
    }

    setCopyFrom(name);

    setForm({ ...form, md_files: toFormMdFiles(project.md_files), open_command: project.open_command });
  }

  // create only: deleted project the git url points at, null = none
  const [deletedProject, setDeletedProject] = useState<Project | null>(null);

  // name of the deleted project whose data was put in the form: saving restores it
  const [restoring, setRestoring] = useState("");

  const restoreId = `${id}-restore`;

  const restorePopover = useRef<HTMLDivElement | null>(null);

  const urlInput = useRef<HTMLInputElement | null>(null);

  const [saving, setSaving] = useState(false);

  const [formError, setFormError] = useState<string | null>(null);

  /**
   * Opened / closed. Edit: the form doesn't start from the given project but from the project loaded again
   * (GET /agents_md/project) - the one of the caller can be old (tabs stay mounted), and "snippets" of md files are
   * sent back as received: old ones would overwrite snippets saved in the meantime by the editor of an md file.
   * Clone: the same fresh project, but as a new one - name: null (create), its ssh url in the field "git url".
   */
  useEffect(() => {
    setFormError(null);

    // every opening starts with nothing picked in "copy md files and snippets from project"
    setCopyFrom("");

    setDeletedProject(null);
    setRestoring("");

    // new project: empty, or filled with "initial" (as it is at the moment of opening)
    setForm(
      editing === null
        ? {
            name: null,
            url: initial?.url ?? "",
            project_dir: initial?.project_dir ?? "",
            // filled below with the default of config.json
            open_command: "",
            md_files: toFormMdFiles((initial?.md_files ?? []).map((md_file) => ({ md_file, snippets: [] }))),
          }
        : null
    );

    if (editing === undefined) {
      return;
    }

    // closed / another project before the response: ignored
    let current = true;

    // for collisions. Failed: no hints in the form, the server still refuses an existing name (409)
    api<{ list: Project[] }>("GET", "/project/list")
      .then((json) => current && setExisting(json.list))
      .catch(() => current && setExisting([]));

    // new project: the field of the command starts with the default of ../config.json (unless already typed in)
    if (editing === null) {
      loadConfig()
        .then(
          (config) =>
            current &&
            setForm((form) =>
              form && form.open_command === "" ? { ...form, open_command: config.open_in_ide_command ?? "" } : form
            )
        )
        .catch(() => {});
    }

    if (editing) {
      api<Project>("GET", `/project?name=${encodeURIComponent(editing.name)}`)
        .then(
          (fresh) =>
            current &&
            setForm({
              name: clone ? null : fresh.name,
              // always filled: the form has the same fields in every mode
              url: fresh.ssh,
              project_dir: fresh.project_dir,
              // its own command, or the default of config.json when the project has none yet
              open_command: fresh.open_command,
              md_files: toFormMdFiles(fresh.md_files),
            })
        )
        .catch((e) => current && setFormError((e as Error).message));
    }

    return () => {
      current = false;
    };
  }, [editing, clone]);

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

  // text of the field "snippets" of one md file changed
  function setSnippets(index: number, snippets: string) {
    setForm(
      (current) =>
        current && {
          ...current,
          md_files: current.md_files.map((row, i) => (i === index ? { ...row, snippets } : row)),
        }
    );
  }

  async function save() {
    if (form === null) {
      return;
    }

    setSaving(true);
    setFormError(null);

    const data = {
      project_dir: form.project_dir,
      open_command: form.open_command,
      md_files: form.md_files
        .map((row) => ({ md_file: row.md_file.trim(), snippets: toSnippets(row.snippets) }))
        // rows left completely empty (like the one every new form starts with) are not sent
        .filter((row) => row.md_file !== "" || row.snippets.length > 0),
    };

    try {
      const project =
        form.name === null
          ? await api<Project>("POST", "/project", {
              url: form.url,
              ...data,
              ...(restoring !== "" && restoring === name ? { restore: true } : {}),
            })
          : await api<Project>("PUT", "/project", { name: form.name, ...data });

      onSaved(project);
    } catch (e) {
      setFormError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  // name the url of the field gives, shown live (edit: the url is fixed, so it is the name of the edited project)
  let name = "";
  let nameError = "";

  if (form !== null && form.url.trim() !== "") {
    try {
      name = normaliseGitUrl(form.url);
    } catch (e) {
      nameError = (e as Error).message;
    }
  }

  // create mode: new project or clone. Known also before the form is loaded
  const creating = editing === null || clone;

  /**
   * Collisions with existing projects.
   *   name:      only when creating (edit: the git url can't be changed, so the name is its own)
   *   directory: in every mode, against all the other projects (edit: the edited one is skipped - its directory
   *              is its own)
   */
  const nameTaken = creating && name !== "" && existing.some((project) => project.name === name);

  const dir = normaliseDir(form?.project_dir ?? "");

  const dirTakenBy =
    dir === ""
      ? undefined
      : existing.find(
          (project) =>
            project.name !== form?.name &&
            (normaliseDir(project.project_dir) === dir || normaliseDir(project.project_dir_abs) === dir)
        );

  // the url points at a deleted project and its data is not in the form (yet)
  const toRestore = creating && deletedProject !== null && deletedProject.name === name && restoring !== name;

  const collision = nameTaken || dirTakenBy !== undefined || toRestore;

  // create: is there a deleted project with the name the url gives. Debounced, the url is being typed
  useEffect(() => {
    setDeletedProject(null);

    if (!creating || name === "") {
      return;
    }

    let current = true;

    const timer = setTimeout(() => {
      api<Project & { deleted: boolean }>("GET", `/project?name=${encodeURIComponent(name)}&deleted=true`)
        .then((project) => {
          if (current && project.deleted) {
            setDeletedProject(project);
          }
        })
        // 404: no such project at all. Anything else: the server refuses to overwrite it anyway (409)
        .catch(() => {});
    }, 300);

    return () => {
      current = false;

      clearTimeout(timer);
    };
  }, [creating, name]);

  // found: the suggestion is shown next to the field
  useEffect(() => {
    if (toRestore) {
      (restorePopover.current as any)?.showPopover({ source: urlInput.current });
    } else {
      restorePopover.current?.hidePopover();
    }
  }, [toRestore]);

  // "Yes": data of the deleted project goes to the form, the git url stays as typed
  function restore() {
    if (deletedProject === null) {
      return;
    }

    setRestoring(deletedProject.name);

    setForm(
      (form) =>
        form && {
          ...form,
          // from the link of ../cli/new_project.sh: where the repository is now
          project_dir: initial?.project_dir || deletedProject.project_dir,
          open_command: deletedProject.open_command,
          md_files: toFormMdFiles(deletedProject.md_files),
        }
    );
  }

  // live validation of the command: required placeholders which are not in it. Not empty = can't be saved
  const missingPlaceholders = REQUIRED_PLACEHOLDERS.filter(
    (placeholder) => !(form?.open_command ?? "").includes(placeholder)
  );

  return (
    <Modal
      open={editing !== undefined}
      onClose={onClose}
      header={
        <>
          <span className={`agents_md_mode ${creating ? "create" : "edit"}`} data-testid="agents-md-projects-mode">
            {creating ? "create" : "edit"}
          </span>
          {editing ? (clone ? `New project, copy of ${editing.name}` : `Project ${editing.name}`) : "New project"}
        </>
      }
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
          {/* collision (create only): can't be saved until the url / directory is changed */}
          <button
            type="button"
            onClick={save}
            disabled={saving || form === null || collision || missingPlaceholders.length > 0}
            data-testid="agents-md-projects-save"
          >
            {saving ? "Saving..." : creating ? "Create project" : "Save changes"}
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
          {/* create only: fills md files (with their snippets) and the command from an existing project */}
          {creating && (
            <div className="agents_md_projects_copy_from">
              <SnippetNameSelect
                value={copyFrom}
                names={existingNames}
                onChange={copy}
                allowCreate={false}
                label="copy md files and snippets from project (optional)"
                testid="agents-md-projects-copy-from"
              />
            </div>
          )}
          {/* the same fields in every mode. Edit: the git url (= name of the project) is shown but can't be changed */}
          {/* gcp-css: control first, label directly after it, placeholder must not be empty */}
          <div className="input-wrapper">
            <input
              ref={urlInput}
              type="text"
              id={`${id}-url`}
              value={form.url}
              onChange={(e) => setForm({ ...form, url: e.target.value })}
              placeholder=" "
              disabled={saving || !creating}
              aria-invalid={nameTaken || nameError !== ""}
              data-testid="agents-md-projects-url"
            />
            <label htmlFor={`${id}-url`}>git url (ssh or https)</label>
            {/* gcp-css helper text: inside of the wrapper, after the label - rendered right under the input */}
            <div className="helper-text" data-testid="agents-md-projects-name">
              {nameError !== "" && <span className="invalid">{nameError}</span>}
              {toRestore && (
                <span className="invalid" data-testid="agents-md-projects-deleted">
                  project {name} was deleted, its data is still there - restore it or change the git url{" "}
                  <button
                    type="button"
                    className="secondary"
                    onClick={restore}
                    data-testid="agents-md-projects-restore-again"
                  >
                    Use its data
                  </button>
                </span>
              )}
              {name !== "" && !nameTaken && !toRestore && (
                <>
                  project: {name}
                  {restoring === name && " - deleted project, it will be restored with the data below"}
                  {!creating && " - the git url of an existing project can't be changed"}
                </>
              )}
              {nameTaken && (
                <span className="invalid" data-testid="agents-md-projects-name-taken">
                  project {name} already exists - change the git url
                </span>
              )}
              {nameError === "" && name === "" && "git@github.com:owner/repo.git or https://github.com/owner/repo.git"}
            </div>
          </div>

          {/* suggestion to restore ("popover-react-popconfirm" skill), opened by the effect above */}
          <div
            ref={restorePopover}
            id={restoreId}
            data-popover
            className="bottom-left agents_md_projects_restore"
            data-testid="agents-md-projects-restore"
            {...{ popover: "auto" }}
          >
            <p>
              Project <b>{deletedProject?.name}</b> existed before and was deleted. Use its data (md files with their
              lists of snippets)? Nothing is saved until "Create project".
            </p>
            <button
              type="button"
              className="secondary"
              data-testid="agents-md-projects-restore-no"
              {...{ popovertarget: restoreId, popovertargetaction: "hide" }}
            >
              No
            </button>
            <button type="button" onClick={restore} data-testid="agents-md-projects-restore-yes">
              Yes, use its data
            </button>
          </div>

          <div className="input-wrapper">
            <input
              type="text"
              id={`${id}-dir`}
              value={form.project_dir}
              onChange={(e) => setForm({ ...form, project_dir: e.target.value })}
              placeholder=" "
              disabled={saving}
              aria-invalid={dirTakenBy !== undefined}
              data-testid="agents-md-projects-dir"
            />
            <label htmlFor={`${id}-dir`}>directory of the project</label>
            <div className="helper-text">
              {dirTakenBy ? (
                <span className="invalid" data-testid="agents-md-projects-dir-taken">
                  this directory is already used by the project {dirTakenBy.name} - change it
                </span>
              ) : (
                "relative to AGENTS_MD_WORKDIR or absolute path"
              )}
            </div>
          </div>

          {/* command which opens a file of the project in an IDE, validated live: see the top comment */}
          <div className="input-wrapper">
            <textarea
              id={`${id}-open-command`}
              className="agents_md_projects_open_command"
              value={form.open_command}
              onChange={(e) => setForm({ ...form, open_command: e.target.value })}
              placeholder=" "
              // height follows the content ("textarea-resize" skill). Unique on the page: one of these modals is open at a time
              data-textareaautoresize="agents-md-projects-open-command"
              rows={3}
              spellCheck={false}
              disabled={saving}
              aria-invalid={missingPlaceholders.length > 0}
              data-testid="agents-md-projects-open-command"
            />
            <label htmlFor={`${id}-open-command`}>command to open a file in IDE</label>
            <div className="helper-text" data-testid="agents-md-projects-open-command-help">
              {missingPlaceholders.length > 0 ? (
                <span className="invalid" data-testid="agents-md-projects-open-command-missing">
                  missing in the command: {missingPlaceholders.join(", ")} - all of $ABSOLUTE_PATH_TO_FILE, $LINE and
                  $COLUMN have to be there, the project can't be saved without them
                </span>
              ) : (
                <>
                  required: $ABSOLUTE_PATH_TO_FILE, $LINE, $COLUMN. Optional: $AGENTS_MD_WORKDIR/$project_dir (absolute
                  directory of this project). Written as in a terminal: quotes, \ at the end of a line
                </>
              )}
            </div>
          </div>

          <h4>md files</h4>
          <p className="hint">relative to the directory of the project: AGENTS.md, docs/MY_FILE.md</p>

          {/* every md file: its path + its snippets. The same in every mode, a new form starts with one empty */}
          {form.md_files.map((row, index) => (
            <React.Fragment key={index}>
              <div className="md_file">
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
              <div className="input-wrapper">
                <textarea
                  id={`${id}-snippets-${index}`}
                  value={row.snippets}
                  onChange={(e) => setSnippets(index, e.target.value)}
                  placeholder=" "
                  // height follows the content ("textarea-resize" skill), rows = minimal height.
                  // The value has to be unique on the page: only one of these modals is open at a time
                  data-textareaautoresize={`agents-md-projects-snippets-${index}`}
                  rows={2}
                  disabled={saving}
                  data-testid={`agents-md-projects-md-file-snippets-${index}`}
                />
                <label htmlFor={`${id}-snippets-${index}`}>snippets of {row.md_file || "this md file"}</label>
                <div className="helper-text">paths of snippets relative to the snippets directory, one per line</div>
              </div>
            </React.Fragment>
          ))}

          {/* one line: "Add md file" on the left, shortcuts at the right border (ProjectsTab.css) */}
          <div className="agents_md_projects_md_file_buttons">
            <button
              type="button"
              className="secondary"
              onClick={() => setForm({ ...form, md_files: [...form.md_files, EMPTY_MD_FILE] })}
              disabled={saving}
              data-testid="agents-md-projects-md-file-add"
            >
              Add md file
            </button>

            {/*
            Shortcuts (primary buttons of gcp-css): the two usual md files, one click each. Hidden when that md file is already on the list.
            Goes into the first completely empty row (a new form starts with one), otherwise a new row
          */}
            {["AGENTS.md", "CLAUDE.md"]
              .filter((name) => !form.md_files.some((row) => row.md_file.trim() === name))
              .map((name) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => {
                    const empty = form.md_files.findIndex(
                      (row) => row.md_file.trim() === "" && row.snippets.trim() === ""
                    );

                    setForm({
                      ...form,
                      md_files:
                        empty === -1
                          ? [...form.md_files, { ...EMPTY_MD_FILE, md_file: name }]
                          : form.md_files.map((row, index) => (index === empty ? { ...row, md_file: name } : row)),
                    });
                  }}
                  disabled={saving}
                  data-testid={`agents-md-projects-md-file-add-${name}`}
                >
                  {name}
                </button>
              ))}
          </div>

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
