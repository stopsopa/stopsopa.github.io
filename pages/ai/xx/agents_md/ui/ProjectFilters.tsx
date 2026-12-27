/**
 * Filters of the fuzzy search of projects (tab "Projects", ProjectsTab.tsx): name, directory, md files, snippets,
 * priority + formula of the score. The same idea as SnippetFilters.tsx of the tab "Snippets", for projects.
 * Only the controls - the state (url, useProjectsSearchParams of urlState.ts) and the request
 * (POST /agents_md/project/search) belong to the parent.
 *
 *   const { params, setParam } = useProjectsSearchParams();
 *   <ProjectFilters value={params} onChange={setParam} />
 *
 *   // body of the request for the current filters: the value as it is
 *   await api<ProjectSearchResponse>("POST", "/project/search", params);
 *
 *   // criteria with something to search for (only these take part in the score)
 *   givenFields(params) -> ["name", "snippets"]
 *
 * All four criteria are fuzzy (typos, parts of words), how the score is built:
 * ../matcher/MATCHER.md "Search of projects".
 *
 * Under them the multi select "Snippets (select)" (TagsField.tsx - "composite-select-react" skill): snippets of the
 * library to choose from (prop allSnippets), typing filters the list. Exact, not fuzzy: "snippets_list" of the
 * request, part of the score of the criterion "snippets" (percent of the selected snippets the project lists).
 *
 *   <ProjectFilters value={params} onChange={setParam} allSnippets={["css/nesting.md", "context/grug.md"]} />
 *
 * Checkbox "not have" on the left of that multi select, rendered only when onNotHave is given. Ticked: the selected
 * snippets are not searched for (no part of the score), the parent shows only projects where at least one of them is
 * not listed (ProjectsTab.tsx).
 *
 *   <ProjectFilters value={params} onChange={setParam} allSnippets={[...]} notHave={true} onNotHave={setNotHave} />
 *
 * Layout: classes of SearchTab.css (.query, .row, .priority, .formula) - they are nested under .agents_md_search,
 * so this component renders its own wrapper with that class.
 */
import React, { useId, useState } from "react";

import type { ProjectField } from "./api.ts";

import { formula } from "./SnippetFilters.tsx";

import TagsField from "./TagsField.tsx";

import { HitSample, isHitKind } from "./Highlight.tsx";

import "./SearchTab.css";

export type ProjectQuery = {
  name: string;
  project_dir: string;
  md_files: string;
  snippets: string;
  // exact paths of snippets selected from the library
  snippets_list: readonly string[];
  // readonly: values coming from the url (useProjectsSearchParams) are readonly arrays
  priority: readonly ProjectField[];
};

type Props = {
  value: ProjectQuery;
  onChange: <K extends keyof ProjectQuery>(key: K, value: ProjectQuery[K]) => void;
  // paths of all snippets of the library: options of the multi select "Snippets (select)"
  allSnippets: string[];
  // prefix of data-testid of every control
  testid?: string;
  // rendered at the beginning of the line with the priority, on the left of it (checkbox "Not in sync" of ProjectsTab.tsx)
  rowStart?: React.ReactNode;
  // checkbox "not have" of the multi select "Snippets (select)". No onNotHave: no checkbox
  notHave?: boolean;
  onNotHave?: (value: boolean) => void;
};

// the four text inputs, in the order they are rendered
const INPUTS: { field: ProjectField; label: string; placeholder: string }[] = [
  { field: "name", label: "Project (fuzzy)", placeholder: "e.g. stopsopa play app" },
  { field: "md_files", label: "Md files (fuzzy)", placeholder: "e.g. claude" },
  { field: "project_dir", label: "Directory (fuzzy)", placeholder: "e.g. SPECIAL_web" },
  { field: "snippets", label: "Snippets (fuzzy)", placeholder: "e.g. context grug" },
];

// criteria which have something to search for (at least one letter / digit / "_": a word for matcher)
// "snippets" also when only snippets are selected in the multi select (snippets_list)
// notHave: the selected snippets only filter the table (checkbox "not have"), they give no score
export function givenFields(value: ProjectQuery, notHave = false): ProjectField[] {
  return INPUTS.map((input) => input.field).filter(
    (field) =>
      /[\p{L}\p{N}_]/u.test(value[field]) || (field === "snippets" && !notHave && value.snippets_list.length > 0)
  );
}

export default function ProjectFilters({
  value,
  onChange,
  allSnippets,
  testid = "agents-md-projects-search",
  rowStart,
  notHave = false,
  onNotHave,
}: Props) {
  const { priority } = value;

  // prefix of ids of the inputs (label "for")
  const id = useId();

  const scoreFormula = formula(priority, givenFields(value, notHave));

  // drag and drop of criteria: the one being dragged and the one under the pointer
  const [dragged, setDragged] = useState<ProjectField | null>(null);

  const [over, setOver] = useState<ProjectField | null>(null);

  /**
   * The dragged criterion takes the place of the target, the ones between them move by one:
   *
   *   [name, project_dir, md_files, snippets], "snippets" dropped on "project_dir" -> [name, snippets, project_dir, md_files]
   */
  function drop(target: ProjectField) {
    if (dragged === null || dragged === target) {
      return;
    }

    const next = priority.filter((field) => field !== dragged);

    next.splice(priority.indexOf(target), 0, dragged);

    onChange("priority", next);
  }

  return (
    <div className="agents_md_search">
      <div className="query">
        {/* gcp-css: control first, label directly after it, placeholder must not be empty */}
        {/* .field: the input + button clearing it, on its right */}
        {INPUTS.map(({ field, label, placeholder }) => (
          <div className="field" key={field}>
            <div className="input-wrapper">
              <input
                type="text"
                id={`${id}-${field}`}
                value={value[field]}
                onChange={(e) => onChange(field, e.target.value)}
                placeholder={placeholder}
                data-testid={`${testid}-${field}`}
              />
              <label htmlFor={`${id}-${field}`}>{label}</label>
            </div>
            {/* look of the matches of this filter in the table (Highlight.tsx). snippets: no column, no look */}
            {isHitKind(field) && <HitSample kind={field} testid={`${testid}-${field}-sample`} />}
            <button
              type="button"
              className="secondary"
              onClick={() => onChange(field, "")}
              disabled={value[field] === ""}
              aria-label={`clear ${label}`}
              data-testid={`${testid}-${field}-clear`}
            >
              ✕
            </button>
          </div>
        ))}
      </div>

      {/* own row (second .query), full width: multi select of snippets of the library, existing ones only */}
      <div className="query">
        <div className="field">
          {/* gcp-css checkbox: flat .checkbox-wrapper, input first, label directly after it */}
          {onNotHave && (
            <div className="checkbox-wrapper not_have">
              <input
                type="checkbox"
                id={`${id}-not-have`}
                checked={notHave}
                onChange={(e) => onNotHave(e.target.checked)}
                data-testid={`${testid}-not-have`}
              />
              <label htmlFor={`${id}-not-have`}>not have</label>
            </div>
          )}
          <TagsField
            value={value.snippets_list}
            onChange={(list) => onChange("snippets_list", list)}
            allTags={allSnippets}
            allowCreate={false}
            label={
              notHave
                ? "Snippets (select) - projects where at least one is not listed"
                : "Snippets (select) - projects which list them"
            }
            testid={`${testid}-snippets_list`}
          />
        </div>
      </div>

      <div className="row">
        {rowStart}
        <span className="label">priority</span>
        <ol className="priority">
          {priority.map((field) => (
            <li
              key={field}
              // drag and drop (left / right): dropped on another criterion takes its place.
              // Only the handle (.handle below) is draggable, the whole element is where it can be dropped
              className={[dragged === field ? "dragging" : "", over === field && dragged !== field ? "over" : ""].join(
                " "
              )}
              onDragOver={(e) => {
                // only our criteria can be dropped here (preventDefault = dropping allowed)
                if (dragged !== null) {
                  e.preventDefault();

                  setOver(field);
                }
              }}
              onDrop={(e) => {
                e.preventDefault();

                drop(field);
              }}
              data-testid={`${testid}-priority-${field}`}
            >
              {/* the only draggable part: the criterion can be moved only by it */}
              <span
                className="handle"
                draggable
                aria-label="drag to change the priority"
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = "move";

                  // firefox doesn't start dragging without any data
                  e.dataTransfer.setData("text/plain", field);

                  // picture following the pointer: the whole criterion, not only the handle
                  e.dataTransfer.setDragImage(e.currentTarget.parentElement as HTMLElement, 10, 10);

                  setDragged(field);
                }}
                onDragEnd={() => {
                  setDragged(null);

                  setOver(null);
                }}
                data-testid={`${testid}-priority-handle-${field}`}
              >
                ⠿
              </span>
              {field}
            </li>
          ))}
        </ol>
        {/* formula of the score for the current query and order, changes with every reorder */}
        <code className="formula" data-testid={`${testid}-formula`}>
          {scoreFormula ?? "nothing to search for: all projects listed, no score"}
        </code>
      </div>
    </div>
  );
}
