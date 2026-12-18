/**
 * Default content of the block "Interface" of the tab "Lab" (BridgeLab.tsx): markdown with the things which
 * are hard for highlighting lines in rendered markdown (MarkdownBridge.ts) - blocks of many lines (list, table,
 * code, quote), a heading glued to a paragraph, nested list, list with an empty line inside, setext heading,
 * html block, link reference definitions (no output), several empty lines in a row, a paragraph of two lines.
 */
export const SAMPLE_MARKDOWN = `# Title of the document
First paragraph glued to the heading,
it has two lines.

## List

- first item
- second item
  - nested item
  - nested item two

- item after an empty line (the same list)
1. ordered starts a new list
2. second

## Table

| name   | value | note              |
| ------ | ----- | ----------------- |
| alpha  | 1     | **bold** in cell  |
| beta   | 2     | \`code\` in cell    |

## Code

\`\`\`js
function hello(name) {

  return \`hello \${name}\`;
}
\`\`\`

> Quote of one line
> and the second line
>
> - list in the quote



Setext heading
--------------

<details>
<summary>html block</summary>

Paragraph inside of the html block.

</details>

Paragraph with a [reference link][ref] and a line break
after two spaces.

[ref]: https://example.com

---

Last paragraph.
`;
