/**
 * Block "Interface" of the tab "Lab": playground of ContentBridge (bridge/ContentBridge.ts) - the one interface
 * of the two components which show content in this UI: <ace-editor> (bridge/AceBridge.ts) and <zero-md>
 * (bridge/MarkdownBridge.ts). Nothing here talks to the server.
 *
 *   left  - textarea with the content + ranges of lines to highlight
 *   right - tabs "edit" (<ace-editor>), "preview" (<zero-md>) and "interface" (overview of ContentBridge, its
 *           methods and the two classes implementing it - InterfaceOverview below)
 *
 * What is tried here, through the interface only:
 *   setContent  - typing / pasting in the textarea pushes the text to the component of the opened tab.
 *                 Another tab opened: that component gets the text.
 *   onChange    - typing in <ace-editor> comes back to the textarea (and the counter of onChange goes up)
 *   highlight   - ranges with both numbers typed are sent to the component of the opened tab, again on every change
 *                 of the ranges and when the tab changes. Lines as matcher reports them (1-based, inclusive):
 *                 Ace marks exactly those lines, markdown marks every block touched by them.
 *                 Selecting text in the textarea (mouse or shift + keys, on release) adds the range of lines of the
 *                 selection - the same as "+ range" with both numbers typed. The same range as the last one: not added.
 *
 * Ranges and the opened tab are in the url (useBridgeLabParams of urlState.ts), the content is not (it starts as
 * SAMPLE_MARKDOWN: markdown with the cases hard for highlighting of blocks).
 */
import React, { useEffect, useRef, useState } from "react";

import { Tabs, Tab } from "../../../../tabs/Tabs.tsx";

import { AceBridge } from "./bridge/AceBridge.ts";

import { MarkdownBridge } from "./bridge/MarkdownBridge.ts";

import type { ContentBridge, LineRange } from "./bridge/ContentBridge.ts";

import { SAMPLE_MARKDOWN } from "./bridge/sampleMarkdown.ts";

import { BRIDGE_LAB_TABS, useBridgeLabParams, type BridgeLabRange } from "./urlState.ts";

import "./BridgeLab.css";

export default function BridgeLab() {
  const { params, setParam } = useBridgeLabParams();

  // the hook gives them as readonly arrays, here they are only read and replaced as a whole
  const ranges = params.ranges as unknown as BridgeLabRange[];

  const setRanges = (next: BridgeLabRange[]) => setParam("ranges", next);

  const tab = params.tab;

  const [text, setText] = useState(SAMPLE_MARKDOWN);

  // how many times onChange of the bridge of <ace-editor> was called
  const [changes, setChanges] = useState(0);

  const aceElement = useRef<HTMLElement | null>(null);

  const markdownElement = useRef<HTMLElement | null>(null);

  // bridge of the component of the opened tab, null for the tab "interface" (no component there)
  function bridge(): ContentBridge | null {
    if (tab === "interface") {
      return null;
    }

    if (tab === "preview") {
      return markdownElement.current ? MarkdownBridge.of(markdownElement.current) : null;
    }

    return aceElement.current ? AceBridge.of(aceElement.current) : null;
  }

  // onChange: edits of the user in <ace-editor> -> textarea
  useEffect(() => {
    if (!aceElement.current) {
      return;
    }

    return AceBridge.of(aceElement.current).onChange((content) => {
      setText(content);

      setChanges((changes) => changes + 1);
    });
  }, []);

  // setContent: textarea -> component of the opened tab (the same text: nothing happens there, no loop with onChange)
  useEffect(() => {
    bridge()?.setContent(text);
  }, [text, tab]);

  // only ranges with both numbers
  const complete = ranges.filter((range): range is LineRange => range[0] !== null && range[1] !== null);

  const key = JSON.stringify(complete);

  // highlight: on every change of the complete ranges and of the tab
  useEffect(() => {
    bridge()?.highlight(complete);
  }, [key, tab]);

  /**
   * Selection in the textarea -> new range of its lines (1-based, inclusive). Called on release of the mouse / key,
   * not on every change of the selection while dragging. A selection which ends at the very beginning of a line
   * (whole lines selected, new line included) doesn't take that line.
   */
  function addSelection(textarea: HTMLTextAreaElement) {
    const { selectionStart, selectionEnd, value } = textarea;

    if (selectionStart === selectionEnd) {
      return;
    }

    const lineAt = (offset: number) => value.slice(0, offset).split("\n").length;

    const first = lineAt(selectionStart);

    const last = Math.max(first, lineAt(value[selectionEnd - 1] === "\n" ? selectionEnd - 1 : selectionEnd));

    const previous = ranges[ranges.length - 1];

    if (previous && previous[0] === first && previous[1] === last) {
      return;
    }

    setRanges([...ranges, [first, last]]);
  }

  function setRange(index: number, part: 0 | 1, value: string) {
    setRanges(
      ranges.map((range, i) => {
        if (i !== index) {
          return range;
        }

        const next: BridgeLabRange = [range[0], range[1]];

        next[part] = /^\d+$/.test(value) ? Number(value) : null;

        return next;
      })
    );
  }

  return (
    <div className="agents_md_bridge_lab no-gcp-css" data-testid="agents-md-bridge-lab">
      <h3>Interface</h3>

      <div className="agents_md_bridge_lab_columns">
        {/* left: content and ranges. Buttons: gcp-css ("gcp-css" skill, class on the rows of buttons only) */}
        <div className="agents_md_bridge_lab_controls">
          <p className="agents_md_bridge_lab_tools gcp-css">
            <span>content (setContent / onChange)</span>
            <span data-testid="agents-md-bridge-lab-changes">onChange: {changes}</span>
            <button
              type="button"
              className="secondary"
              onClick={() => setText(SAMPLE_MARKDOWN)}
              data-testid="agents-md-bridge-lab-sample"
            >
              sample
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => setText("")}
              data-testid="agents-md-bridge-lab-empty"
            >
              empty
            </button>
          </p>

          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            // selection -> new range (addSelection)
            onMouseUp={(e) => addSelection(e.currentTarget)}
            onKeyUp={(e) => e.shiftKey && addSelection(e.currentTarget)}
            rows={20}
            spellCheck={false}
            data-testid="agents-md-bridge-lab-text"
          />

          <p className="agents_md_bridge_lab_tools gcp-css">
            <span>highlight (first - last line)</span>
            <button
              type="button"
              onClick={() => setRanges([...ranges, [null, null]])}
              data-testid="agents-md-bridge-lab-range-add"
            >
              + range
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => setRanges([])}
              data-testid="agents-md-bridge-lab-range-clear"
            >
              clear
            </button>
          </p>

          {ranges.length === 0 && <p className="agents_md_bridge_lab_none">no ranges</p>}

          {ranges.map(([first, last], i) => (
            <p
              key={i}
              className="agents_md_bridge_lab_range"
              data-complete={first !== null && last !== null ? "true" : "false"}
              data-testid={`agents-md-bridge-lab-range-${i}`}
            >
              <input
                type="number"
                min={1}
                value={first ?? ""}
                onChange={(e) => setRange(i, 0, e.target.value)}
                placeholder="first"
                data-testid={`agents-md-bridge-lab-range-${i}-first`}
              />
              -
              <input
                type="number"
                min={1}
                value={last ?? ""}
                onChange={(e) => setRange(i, 1, e.target.value)}
                placeholder="last"
                data-testid={`agents-md-bridge-lab-range-${i}-last`}
              />
              {/* gcp-css only on the button: the number inputs of the row stay plain */}
              <span className="gcp-css">
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setRanges(ranges.filter((_, j) => j !== i))}
                  data-testid={`agents-md-bridge-lab-range-${i}-remove`}
                >
                  remove
                </button>
              </span>
              {(first === null || last === null) && (
                <span className="agents_md_bridge_lab_incomplete">not complete: not sent</span>
              )}
            </p>
          ))}
        </div>

        {/* right: the two components, both mounted (Tabs hides the inactive one) */}
        <div className="agents_md_bridge_lab_view">
          <Tabs index={BRIDGE_LAB_TABS.indexOf(tab)} onChange={(index) => setParam("tab", BRIDGE_LAB_TABS[index])}>
            <Tab label="edit" buttonProps={{ "data-testid": "agents-md-bridge-lab-tab-edit" }}>
              {React.createElement("ace-editor", {
                ref: aceElement,
                // unique among all <ace-editor> of the page
                id: "agents-md-bridge-lab-ace",
                lang: "markdown",
                "min-height-lines": "20",
                "data-testid": "agents-md-bridge-lab-ace",
              })}
            </Tab>
            <Tab label="preview" buttonProps={{ "data-testid": "agents-md-bridge-lab-tab-preview" }}>
              {React.createElement("zero-md", {
                ref: markdownElement,
                "data-testid": "agents-md-bridge-lab-markdown",
              })}
            </Tab>
            <Tab label="interface" buttonProps={{ "data-testid": "agents-md-bridge-lab-tab-interface" }}>
              <InterfaceOverview />
            </Tab>
          </Tabs>
        </div>
      </div>
    </div>
  );
}

/**
 * Tab "interface": what ContentBridge is (bridge/ContentBridge.ts) - name, the two classes implementing it,
 * methods and properties. Static text: keep it in step with the files of bridge/ when they change.
 */
function InterfaceOverview() {
  return (
    <div className="agents_md_bridge_lab_overview" data-testid="agents-md-bridge-lab-overview">
      <p>
        Interface <code>ContentBridge</code> (<code>bridge/ContentBridge.ts</code>): one way of talking to the two
        components which show content in this UI. The logic (<code>MdFileEditor.tsx</code>,{" "}
        <code>SnippetEditor.tsx</code>, this lab) doesn&apos;t care which of them is on the screen.
      </p>

      <h4>Implemented by</h4>
      <table>
        <thead>
          <tr>
            <th>class</th>
            <th>file</th>
            <th>component</th>
            <th>highlight</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>
              <code>AceBridge</code>
            </td>
            <td>
              <code>bridge/AceBridge.ts</code>
            </td>
            <td>
              <code>&lt;ace-editor&gt;</code> - editable
            </td>
            <td>exact lines (Ace marker per range)</td>
          </tr>
          <tr>
            <td>
              <code>MarkdownBridge</code>
            </td>
            <td>
              <code>bridge/MarkdownBridge.ts</code>
            </td>
            <td>
              <code>&lt;zero-md&gt;</code> - rendered markdown, view only
            </td>
            <td>whole blocks sharing at least one line with a range</td>
          </tr>
        </tbody>
      </table>

      <h4>Methods of the interface</h4>
      <table>
        <thead>
          <tr>
            <th>method</th>
            <th>what it does</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>
              <code>setContent(text: string): void</code>
            </td>
            <td>
              replaces the whole content, never fires onChange, the same text again: nothing happens.{" "}
              <code>AceBridge</code>: nothing selected after it (Ace selects all on assigning)
            </td>
          </tr>
          <tr>
            <td>
              <code>getContent(): string</code>
            </td>
            <td>content as it is now: last setContent + edits of the user</td>
          </tr>
          <tr>
            <td>
              <code>onChange(listener: (text: string) =&gt; void): () =&gt; void</code>
            </td>
            <td>
              listener after every edit of the user, returns unsubscribe. <code>MarkdownBridge</code>: never called
            </td>
          </tr>
          <tr>
            <td>
              <code>highlight(ranges: LineRange[], options?: HighlightOptions): void</code>
            </td>
            <td>
              marks ranges of lines, replaces the previous ones (<code>[]</code>: nothing). Lines exactly as matcher
              reports them. <code>{"{ reveal: true }"}</code>: scrolls to the first one when it is not on the screen
            </td>
          </tr>
          <tr>
            <td>
              <code>getCursorLine(): number | undefined</code>
            </td>
            <td>
              line of the cursor, 1-based. <code>undefined</code>: not ready yet, or no cursor at all (
              <code>MarkdownBridge</code>: always)
            </td>
          </tr>
          <tr>
            <td>
              <code>setCursorLine(line: number): void</code>
            </td>
            <td>
              cursor to the beginning of the line (clamped to the document), nothing selected.{" "}
              <code>MarkdownBridge</code>: nothing happens
            </td>
          </tr>
        </tbody>
      </table>

      <h4>Types and helpers (ContentBridge.ts)</h4>
      <ul>
        <li>
          <code>LineRange = [number, number]</code> - first and last line, 1-based, inclusive (
          <code>similarity_start</code>, <code>similarity_end</code> of matcher)
        </li>
        <li>
          <code>HighlightOptions = {"{ reveal?: boolean }"}</code>
        </li>
        <li>
          <code>validRanges(ranges)</code> - only integers, 1 &lt;= first &lt;= last
        </li>
        <li>
          <code>overlaps(block, ranges)</code> - block shares at least one line with any range
        </li>
      </ul>

      <h4>Members of the classes (not in the interface)</h4>
      <table>
        <thead>
          <tr>
            <th>member</th>
            <th>class</th>
            <th>what it is</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>
              <code>static of(element): XBridge</code>
            </td>
            <td>both</td>
            <td>the only way to get a bridge: the same instance for the same element (state lives in it)</td>
          </tr>
          <tr>
            <td>
              <code>readonly element</code>
            </td>
            <td>both</td>
            <td>
              the wrapped element (<code>&lt;ace-editor&gt;</code> / <code>&lt;zero-md&gt;</code>)
            </td>
          </tr>
          <tr>
            <td>
              <code>getAce(): any</code>
            </td>
            <td>
              <code>AceBridge</code>
            </td>
            <td>
              native Ace, null until the component is ready. Only for what is Ace's alone: scrolling to the cursor,
              following its moves (<code>revealCursor()</code> of <code>MdFileEditor.tsx</code> /{" "}
              <code>SnippetEditor.tsx</code>)
            </td>
          </tr>
          <tr>
            <td>
              <code>scrollPageTo(ace, element, behavior)</code>
            </td>
            <td>
              exported by <code>AceBridge.ts</code>
            </td>
            <td>scrolls the window to a part of Ace (marker, cursor) without scrolling boxes of Ace</td>
          </tr>
          <tr>
            <td>
              <code>zeroMdReady: Promise&lt;void&gt;</code>
            </td>
            <td>
              exported by <code>MarkdownBridge.ts</code>
            </td>
            <td>
              <code>&lt;zero-md&gt;</code> registered with the parser which marks blocks with their lines
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
