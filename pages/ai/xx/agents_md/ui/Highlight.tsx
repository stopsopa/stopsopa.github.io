/**
 * Shows in the table of snippets (SearchTab.tsx, SnippetPicker.tsx) WHY a row was found: the parts of the text
 * which gave the score are wrapped in <mark class="agents_md_hit agents_md_hit_KIND">. The search itself is done by the matcher - it returns only numbers,
 * so its rules (../matcher/MATCHER.md "Fuzzy", "Counting") are repeated here, only to find what to mark.
 * Keep both in sync when the rules of the matcher change.
 *
 * Every criterion has its own look (Highlight.css), so it is visible which filter matched which part.
 * The same look is shown as a sample next to every input of the filters (<HitSample kind="..." />):
 *
 *   KIND          look                          where
 *   description   yellow background             column "description"
 *   body          blue border                   tooltip with the body
 *   path          bold, violet underline        column "snippet"
 *   dir           green background              column "snippet" (directories only)
 *   tags          yellow background             column "tags"
 *
 *   tab "Projects" (ProjectsTab.tsx, SnippetAddToProjects.tsx), the same looks for its own criteria:
 *   name          yellow background             column "project"
 *   project_dir   bold, violet underline        column "directory"
 *   md_files      blue border                   column "md files"
 *   (snippets: not shown in the table, nothing to mark)
 *
 *   path and dir can mark the same letters: both looks are applied together (bold + underline on green).
 *
 * Fuzzy criteria (description, body, path, name, project_dir, md_files) have two strengths of a match, the second one with a weaker look
 * (class agents_md_hit_KIND_weak: pale and dashed / dotted, Highlight.css), both shown as samples by the inputs:
 *
 *   strong     the same word, or the word of the query is a part of the word ("codi" in "coding")
 *   possible   only similar (typo, levenshtein < 0.5 of the longer word): "codinode" vs "coding" - 3 edits of 8,
 *              the matcher still gives it a score (1 - 3/8 = 62), but it may be a coincidence
 *
 *   // fuzzy (description, body): words of the text matching any word of the query
 *   <Fuzzy text="Use native css nesting" query="nestin csss" kind="description" />
 *       Use native <mark>css</mark> <mark>nestin</mark>g
 *         - the same word: the whole word is marked (strong)
 *         - word of the query is a part of the word of the text: only that part is marked (strong)
 *         - similar (typo): the whole word is marked (possible - weak look)
 *
 *   // path of the snippet: dir (counting) - directories which are among the selected segments, the file name is
 *   // never marked; path (fuzzy) - words of the whole path (file name included) matching the query
 *   <SnippetPath path="project/node_js/typescript/strip.md" segments={["typescript"]} query="strip" />
 *       project/node_js/<mark dir>typescript</mark>/<mark path>strip</mark>.md
 *
 *   // counting (tags): tags of the snippet which are among the selected ones
 *   <TagList tags={["node", "typescript"]} selected={["node"]} />
 *       <mark>node</mark>, typescript
 *
 * Empty query / no segments / nothing selected: plain text, nothing marked.
 */
import React, { useId } from "react";

import "./Highlight.css";

// word = letters, digits and "_", everything else separates words (the same as in the matcher)
const WORD = /[\p{L}\p{N}_]+/gu;

// the same limit as in the matcher: words which differ this much or more are different words ("codi" vs "node")
const MAX_DISTANCE = 0.5;

// number of edits (insert, delete, replace of one character) changing a into b
function levenshtein(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);

  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];

    for (let j = 1; j <= b.length; j += 1) {
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }

    previous = current;
  }

  return previous[b.length];
}

// [start, end) of the part to mark, weak: only similar (typo), not the same and not a part
type Hit = { start: number; end: number; weak: boolean };

/**
 * Which parts of the word (lowercase) to mark for the given words of the query, [] = nothing.
 * The strongest kind of match wins: the same > part of it > similar.
 * Parts: every occurrence of every word of the query - one word of the text can hold several of them
 * ("_" joins words: "stopsopa__telazekah" is one word, query "sopa ka" marks both "sopa" and "ka").
 *
 *   hit("typescript", ["typescript"])          -> [0, 10]                the same
 *   hit("typescript", ["script"])              -> [4, 10]                part of it
 *   hit("stopsopa__telazekah", ["sopa", "ka"]) -> [4, 8], [16, 18]       parts of it, all of them
 *   hit("typescript", ["typscript"])           -> [0, 10, weak]          similar (typo)
 *   hit("typescript", ["bash"])                -> []
 */
function hit(word: string, query: string[]): Hit[] {
  const parts: Hit[] = [];

  let similar = false;

  for (const q of query) {
    if (word === q) {
      return [{ start: 0, end: word.length, weak: false }];
    }

    for (let index = word.indexOf(q); index !== -1; index = word.indexOf(q, index + 1)) {
      parts.push({ start: index, end: index + q.length, weak: false });
    }

    if (!word.includes(q) && levenshtein(word, q) / Math.max(word.length, q.length) < MAX_DISTANCE) {
      similar = true;
    }
  }

  if (parts.length > 0) {
    return parts;
  }

  return similar ? [{ start: 0, end: word.length, weak: true }] : [];
}

// fuzzy criteria: strong and possible (weak) look
const FUZZY = ["description", "body", "path", "name", "project_dir", "md_files"] as const;

type FuzzyKind = (typeof FUZZY)[number];

// criterion which marked the text - decides the look (Highlight.css)
export type HitKind = FuzzyKind | "dir" | "tags";

// name of a criterion which has a look (criteria of the score tooltip, ScoreTip.tsx)
export const isHitKind = (field: string): field is HitKind =>
  (FUZZY as readonly string[]).includes(field) || field === "dir" || field === "tags";

// look of a mark: the criterion, "_weak" - possible match of a fuzzy criterion (typo only)
type Look = HitKind | `${HitKind}_weak`;

const mark = (text: string, key: number | string, looks: readonly Look[]) => (
  <mark className={["agents_md_hit", ...looks.map((look) => `agents_md_hit_${look}`)].join(" ")} key={key}>
    {text}
  </mark>
);

// parts of the text matching the fuzzy query (can overlap: render() joins them)
function fuzzyRanges(text: string, query: string): Hit[] {
  const wanted = query.toLowerCase().match(WORD) ?? [];

  const ranges: Hit[] = [];

  if (wanted.length === 0) {
    return ranges;
  }

  for (const match of text.matchAll(WORD)) {
    for (const found of hit(match[0].toLowerCase(), wanted)) {
      ranges.push({ start: match.index + found.start, end: match.index + found.end, weak: found.weak });
    }
  }

  return ranges;
}

/**
 * Text cut into pieces by the looks marking each character: consecutive characters with the same looks are one
 * piece, a piece without any look is plain text.
 */
function render(text: string, ranges: [HitKind, Hit[]][]) {
  const kinds: Look[][] = Array.from({ length: text.length }, () => []);

  for (const [kind, list] of ranges) {
    for (const { start, end, weak } of list) {
      const look: Look = weak ? `${kind}_weak` : kind;

      for (let i = start; i < end; i += 1) {
        // overlapping parts ("sop" and "opa" in "sopa"): the same look once
        if (!kinds[i].includes(look)) {
          kinds[i].push(look);
        }
      }
    }
  }

  const nodes: React.ReactNode[] = [];

  let start = 0;

  for (let i = 1; i <= text.length; i += 1) {
    if (i === text.length || kinds[i].join() !== kinds[start].join()) {
      const piece = text.slice(start, i);

      nodes.push(kinds[start].length > 0 ? mark(piece, start, kinds[start]) : piece);

      start = i;
    }
  }

  return <>{nodes}</>;
}

// text with words matching the fuzzy query marked. kind: the look, default yellow (also used by tabs of projects)
export function Fuzzy({ text, query, kind = "description" }: { text: string; query: string; kind?: FuzzyKind }) {
  return render(text, [[kind, fuzzyRanges(text, query)]]);
}

/**
 * Path of a snippet with:
 *   dir  - directories which are among the selected segments (the last part, name of the file, is not a directory)
 *   path - words of the whole path (also of the file name) matching the fuzzy query
 */
export function SnippetPath({ path, segments, query }: { path: string; segments: readonly string[]; query: string }) {
  const wanted = segments.map((segment) => segment.trim().toLowerCase());

  const dirs: Hit[] = [];

  const parts = path.split("/");

  let offset = 0;

  parts.forEach((part, index) => {
    if (index < parts.length - 1 && wanted.includes(part.toLowerCase())) {
      dirs.push({ start: offset, end: offset + part.length, weak: false });
    }

    offset += part.length + 1;
  });

  return render(path, [
    ["dir", dirs],
    ["path", fuzzyRanges(path, query)],
  ]);
}

// any text in the look of the given criterion (names of criteria in the tooltip of the score, ScoreTip.tsx)
export function HitText({ kind, children }: { kind: HitKind; children: string }) {
  return mark(children, 0, [kind]);
}

// where the matches of the criterion are marked: for the explanations of the samples
const WHERE: Record<HitKind, string> = {
  description: 'in the column "description"',
  body: 'in the body - tooltip of the column "snippet"',
  path: 'in the column "snippet" (whole path, file name too)',
  dir: 'in the column "snippet"',
  tags: 'in the column "tags"',
  name: 'in the column "project"',
  project_dir: 'in the column "directory"',
  md_files: 'in the column "md files"',
};

/**
 * Sample of the look of the given criterion, shown next to its input in the filters (SnippetFilters.tsx,
 * ProjectFilters.tsx). Fuzzy criteria: two samples - strong match and possible (typo) match.
 * Every sample has a tooltip above it ("popover-react-tooltip" skill, no "title") explaining what it means.
 */
export function HitSample({ kind, testid }: { kind: HitKind; testid?: string }) {
  const fuzzy = (FUZZY as readonly string[]).includes(kind);

  // ids of the tooltips: the component is rendered many times
  const id = useId();

  const samples: { look: Look; text: string; key: string }[] = fuzzy
    ? [
        {
          key: "strong",
          look: kind,
          text: `Strong match ${WHERE[kind]}: the same word, or what you typed is a part of the word ("codi" in "coding").`,
        },
        {
          key: "weak",
          look: `${kind}_weak`,
          text: `Possible match ${WHERE[kind]}: only a similar word (typo) - less than half of the letters differ ("codinode" vs "coding"). It still adds to the score, but it may be a coincidence.`,
        },
      ]
    : [
        {
          key: "strong",
          look: kind,
          text: `Match ${WHERE[kind]}: ${
            kind === "dir" ? "directory equal to one of the selected segments" : "one of the selected values"
          }.`,
        },
      ];

  return (
    <span className="agents_md_hit_sample" data-testid={testid}>
      {samples.map(({ look, text, key }) => (
        <React.Fragment key={key}>
          <span
            className="agents_md_hit_sample_item"
            tabIndex={0}
            aria-describedby={`${id}-${key}`}
            {...{ popovertarget: `${id}-${key}`, "data-popover-hover": "" }}
            data-testid={testid && `${testid}-${key}`}
          >
            {mark("Aa", key, [look])}
          </span>
          <span
            id={`${id}-${key}`}
            data-popover
            className="top agents_md_hit_sample_tip"
            data-testid={testid && `${testid}-${key}-tip`}
            {...{ popover: "hint" }}
          >
            {text}
          </span>
        </React.Fragment>
      ))}
    </span>
  );
}

// tags of a snippet with the selected ones marked
export function TagList({ tags, selected }: { tags: readonly string[]; selected: readonly string[] }) {
  const wanted = selected.map((tag) => tag.trim().toLowerCase());

  return (
    <>
      {tags.map((tag, index) => (
        <React.Fragment key={tag}>
          {index > 0 && ", "}
          {wanted.includes(tag.toLowerCase()) ? mark(tag, tag, ["tags"]) : tag}
        </React.Fragment>
      ))}
    </>
  );
}
