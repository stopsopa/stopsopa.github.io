/**
 * Tooltip of the column "score" of the tables of snippets (SearchTab.tsx, SnippetPicker.tsx) and of projects
 * (ProjectsTab.tsx - criteria name, project_dir, md_files, snippets, ../matcher/MATCHER.md "Search of projects",
 * the same way of building the score): how the score of
 * the hovered row was built. The matcher returns only numbers (../matcher/MATCHER.md "Score"), so the formula is
 * rebuilt here from the current priority and the scores of the criteria of that row - the same as formula() of
 * SnippetFilters.tsx, so it follows every change of the priority.
 *
 *   score =  (  4 ×  tags  +  2 ×  description  +  1 ×  path  )  /  7      formula
 *      64 =  (  4 ×  100   +  2 ×  0            +  1 ×  50    )  /  7      substituted
 *         =  (      400    +       0            +       50    )  /  7      products
 *         =  64.29 → 64                                                    result, rounded as the matcher does
 *
 * Columns of the rows are aligned (a table): every number is under its slot of the formula.
 * Criteria are colored as their matches in the table (Highlight.tsx).
 *
 * One tooltip for all cells of the column: the parent keeps the hovered row and renders <ScoreTip> once,
 * every cell points to it:
 *
 *   const [scoreItem, setScoreItem] = useState<SearchItem | null>(null);
 *   <td popoverTarget={scoreTipId} data-popover-hover aria-describedby={scoreTipId}
 *       onMouseEnter={() => setScoreItem(item)}>{item.score ?? "-"}</td>
 *   <ScoreTip id={scoreTipId} item={scoreItem} priority={priority} testid="agents-md-search-score-tip" />
 */
import React from "react";

import { HitText, isHitKind } from "./Highlight.tsx";

import "./ScoreTip.css";

// row of the search: of snippets (SearchItem) or of projects (ProjectSearchItem)
type Scored = { score: number | null; scores: Partial<Record<string, number | null>> };

type Props = {
  id: string;
  // hovered row, null: nothing hovered yet
  item: Scored | null;
  // current order of the criteria
  priority: readonly string[];
  testid?: string;
};

// name of a criterion in its look of the table (Highlight.tsx), plain when it has none (snippets of projects)
const Name = ({ field }: { field: string }) => (isHitKind(field) ? <HitText kind={field}>{field}</HitText> : <>{field}</>);

function Breakdown({ item, priority }: { item: Scored; priority: readonly string[] }) {
  // criteria given in the query: the matcher returns null for the ones which were not
  const active = priority.filter((field) => item.scores[field] != null);

  if (active.length === 0) {
    return <div>nothing to search for: no score</div>;
  }

  const value = (field: string) => Number(item.scores[field]);

  if (active.length === 1) {
    return (
      <table>
        <tbody>
          <tr>
            <td>score</td>
            <td>=</td>
            <td>
              <Name field={active[0]} />
            </td>
          </tr>
          <tr>
            <td>{item.score ?? "-"}</td>
            <td>=</td>
            <td>{value(active[0])}</td>
          </tr>
        </tbody>
      </table>
    );
  }

  const weights = active.map((_, index) => 2 ** (active.length - 1 - index));

  const sum = weights.reduce((a, b) => a + b, 0);

  const exact = active.reduce((total, field, index) => total + value(field) * weights[index], 0) / sum;

  // one row of the table: cells of the terms between "(" and ")", the rest around them is the same in every row
  const row = (first: React.ReactNode, term: (field: string, index: number) => [React.ReactNode, React.ReactNode]) => (
    <tr>
      <td>{first}</td>
      <td>=</td>
      <td>(</td>
      {active.map((field, index) => {
        const [weight, slot] = term(field, index);

        return (
          <React.Fragment key={field}>
            {index > 0 && <td>+</td>}
            <td className="weight">{weight}</td>
            <td>{slot}</td>
          </React.Fragment>
        );
      })}
      <td>)</td>
      <td>/</td>
      <td>{sum}</td>
    </tr>
  );

  return (
    <table>
      <tbody>
        {row("score", (field, index) => [`${weights[index]} ×`, <Name field={field} />])}
        {row(item.score ?? "-", (field, index) => [`${weights[index]} ×`, value(field)])}
        {row("", (field, index) => ["", value(field) * weights[index]])}
        <tr>
          <td></td>
          <td>=</td>
          <td colSpan={active.length * 3 + 2} className="result">
            {Math.round(exact * 100) / 100} → {Math.round(exact)}
          </td>
        </tr>
      </tbody>
    </table>
  );
}

export default function ScoreTip({ id, item, priority, testid }: Props) {
  return (
    <div id={id} data-popover className="bottom agents_md_score_tip" data-testid={testid} {...{ popover: "hint" }}>
      {item && <Breakdown item={item} priority={priority} />}
    </div>
  );
}
