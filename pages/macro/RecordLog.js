import delay from "nlab/delay.js";

/**
 * tool.list()
 *   to see what is put to macro stack for play
 * console.log(JSON.stringify(tool.list().list, null, 4))
 * 
 * window.debug = true
 *   to slow down play feature
 *   look to console when this is turned on, it will print first what it will do after
 * 
 * 
 *  
 * tool.injectList([["_delegation_typefind",{"needle":"ujm","wrap":true,"caseSensitive":false,"wholeWord":false,"regExp":false}],["gotowordleft"],"-",["gotowordright"],"-",["findnext"],["gotowordleft"],"-",["gotowordright"],"-",["_delegation_typefind",{"needle":"yhn","wrap":true,"caseSensitive":false,"wholeWord":false,"regExp":false}],["gotowordleft"],"-",["gotowordright"],"-",["gotolinestart"],["selectwordright"],["copy"],["gotowordright"],["paste"]," ",["golinedown"],["gotolinestart"]])
 * window.debug = true;
 * 
 * [
    [
        "_delegation_typefind",
        {
            "needle": "ujm",
            "wrap": true,
            "caseSensitive": false,
            "wholeWord": false,
            "regExp": false
        }
    ],
    [
        "gotowordleft"
    ],
    "-",
    [
        "gotowordright"
    ],
    "-",
    [
        "findnext"
    ],
    [
        "gotowordleft"
    ],
    "-",
    [
        "gotowordright"
    ],
    "-",
    [
        "_delegation_typefind",
        {
            "needle": "yhn",
            "wrap": true,
            "caseSensitive": false,
            "wholeWord": false,
            "regExp": false
        }
    ],
    [
        "gotowordleft"
    ],
    "-",
    [
        "gotowordright"
    ],
    "-",
    [
        "gotolinestart"
    ],
    [
        "selectwordright"
    ],
    [
        "copy"
    ],
    [
        "gotowordright"
    ],
    [
        "paste"
    ],
    " ",
    [
        "golinedown"
    ],
    [
        "gotolinestart"
    ]
]
 * 
 * 
 * Search steps - "search for this phrase" or "search for whatever is in the clipboard":
 *   ["_delegation_typefind", { needle, wrap, caseSensitive, wholeWord, regExp }]
 *     phrase typed (or pasted) in the search box of ACE, fixed: play always searches for "needle".
 *     Recorded when the recorder didn't witness copying of that phrase.
 *   ["search_clipboard", { wrap, caseSensitive, wholeWord, regExp }]
 *   ["search_clipboard", { trim: true, wrap, caseSensitive, wholeWord, regExp }]
 *     the same, but the phrase is not stored: play searches for what was copied/cut by the steps played before
 *     (dynamic, like plain ["paste"]). Recorded when the searched phrase is exactly what was copied earlier
 *     in this recording. "trim: true" - the phrase was the copied text without surrounding white spaces
 *     (word selected together with the space before it).
 *   ["findnext", { clipboard: true, wrap, ... }] / ["findprevious", { clipboard: true, ... }]
 *     jump to next/previous match of what is in the clipboard of the macro, for the same reason
 *     ("trim: true" works here too)
 *
 * Shapes of recorded steps which carry a snapshot taken at record time:
 *   ["findnext", { needle, wrap, caseSensitive, wholeWord, regExp }]
 *   ["findprevious", { ...same }]
 *     cmd+g / cmd+shift+g: phrase might have been searched before record was switched on,
 *     so there is no "_delegation_typefind" in the list to look for - last search of the editor is stored in the step
 *     Play works like cmd+g in ACE: not empty selection is searched first, otherwise the phrase from the step
 *   ["paste", { text }]
 *     paste of something what was copied before recording (or outside of the editor) - fixed text.
 *     Plain ["paste"] means: pasted text is what was copied/cut earlier in this recording,
 *     so paste what play copied (dynamic)
 *   ["cut"] works like ["copy"] + removing the selection
 *
 * NOTICE: only keyboard is recorded (ACE commands). Selection or moving cursor with mouse is not recorded.
 *
 * test data for editor:

aaa abc ujm ddd ujm yhn ol end
bbb abc ujm ddd ujm yhn ol end
ccc ujm ddd ujm yhn ol end
ddd abc ujm ujm ol yhn end
eee ujm ol  ujm yhn

zzz abc ujm ddd  ujm yhn ol end

 */

const log = console.log;

let list = [];
let prevPos = null;
let editor;
let stopAdding = false;

let clipboard = "";

/**
 * Last search of the editor (what cmd+g is going to use), in the shape of "_delegation_typefind" args
 */
function lastSearchSnapshot() {
  try {
    const { needle, wrap, caseSensitive, wholeWord, regExp } = editor.$search.$options;

    if (typeof needle === "string" && needle.length > 0) {
      return {
        needle,
        wrap,
        caseSensitive: caseSensitive || false,
        wholeWord: wholeWord || false,
        regExp: regExp || false,
      };
    }
  } catch (e) {
    log("RecordLog.js error: lastSearchSnapshot: ", e);
  }
}

/**
 * Record time: when the phrase is what was copied earlier in this recording, it is replaced with the reference
 * to the clipboard: { needle, ...rest } -> { clipboard: true, ...rest }, so play will search for what it copied.
 * Otherwise options are returned untouched (fixed phrase).
 */
function needleToClipboard(options) {
  if (options && typeof recordClipboard === "string" && recordClipboard.length > 0) {
    const { needle, ...rest } = options;

    if (needle === recordClipboard) {
      return { clipboard: true, ...rest };
    }

    if (needle === recordClipboard.trim() && needle.length > 0) {
      return { clipboard: true, trim: true, ...rest };
    }
  }

  return options;
}

/**
 * Play time, the opposite of needleToClipboard(): { clipboard: true, ...rest } -> { needle, ...rest }
 * with what was copied by the steps played so far. Options with fixed phrase are returned untouched.
 */
function clipboardToNeedle(options) {
  if (options && options.clipboard) {
    const { clipboard: flag, trim, ...rest } = options;

    return { needle: trim ? clipboard.trim() : clipboard, ...rest };
  }

  return options;
}

function isSearchStep(step) {
  return Array.isArray(step) && (step[0] === "_delegation_typefind" || step[0] === "search_clipboard");
}

/**
 * What was copied during current recording, to tell on paste if it is "our" text (dynamic paste) or foreign one
 *   null   - nothing copied in this recording yet
 *   true   - cut happened: text is not reachable in afterExec (selection already removed), assume next paste is ours
 *   string - text of the last recorded copy
 */
let recordClipboard = null;

/**
 * Executes step number i of the list in the focused editor
 */
function execStep(i) {
  const command = list[i];

  if (typeof command === "string") {
    // log(`typing >${command}<`);
    Array.from(command).forEach((letter) => {
      // log(`letter >${letter}<`);
      editor.execCommand("insertstring", letter);
    });
  } else {
    switch (command[0]) {
      case "_delegation_typefind":
      case "search_clipboard":
        {
          const { needle, ...rest } =
            command[0] === "search_clipboard" ? clipboardToNeedle({ clipboard: true, ...command[1] }) : command[1];

          if (typeof needle !== "string" || needle.length === 0) {
            log("skipping search_clipboard, nothing copied by the macro so far");

            break;
          }

          // log("triggering find", JSON.stringify([needle, rest]));

          // editor.execCommand("find", command[1]);
          // like typing in the search box: match under the cursor counts.
          // Explicit, because skipCurrent: true stays in the options of the editor after every find next
          editor.find(needle, { ...rest, skipCurrent: false, backwards: false });
        }

        break;
      case "findnext":
      case "findprevious":
        {
          const backwards = command[0] === "findprevious";

          const copy = Array.from(list);

          const slice = copy.slice(0, i + 1);

          // log("find ------ slice", JSON.stringify(slice, null, 4));

          slice.reverse();

          // log("reverse", JSON.stringify(slice, null, 4));

          const lastFindType = slice.find(isSearchStep);

          // log(`findnext`, JSON.stringify(lastFindType, null, 4));

          // snapshot from the record time first, then last typed search from the list
          let options = command[1];

          if (!options && lastFindType) {
            options =
              lastFindType[0] === "search_clipboard" ? { clipboard: true, ...lastFindType[1] } : lastFindType[1];
          }

          options = clipboardToNeedle(options);

          if (options && typeof options.needle === "string" && options.needle.length > 0) {
            const { needle, ...rest } = options;

            // only restore the state of the search, the command itself decides what to look for
            // (the same as on cmd+g: selected text first, then last phrase)
            editor.$search.set({ needle, ...rest });
          }

          if (backwards) {
            editor.findPrevious();
          } else {
            editor.findNext();
          }
        }
        break;
      case "copy":
        clipboard = editor.getSelectedText();
        // log(`copy >${clipboard}<`);
        break;
      case "cut":
        clipboard = editor.getSelectedText();

        editor.execCommand("cut");
        break;
      case "paste":
        // log(`paste >${clipboard}<`, JSON.stringify(tool.list(), null, 4));
        {
          const text = command[1] ? command[1].text : clipboard;

          if (typeof text === "string" && text.length > 0) {
            editor.execCommand("paste", text);
          }
        }
        break;
      default:
        if (command.length === 1) {
          editor.execCommand(command[0]);
        } else {
          editor.execCommand(command[0], command[1]);
        }
        break;
    }
  }
}

/**
 * Listeners called with the list every time it changes (RecordedSteps.jsx shows it live)
 */
const listeners = new Set();

function notify() {
  listeners.forEach((fn) => {
    try {
      fn(list);
    } catch (e) {
      log("RecordLog.js error: listener: ", e);
    }
  });
}

const tool = {
  /**
   * const unsubscribe = tool.subscribe((list) => {});
   */
  subscribe: (fn) => {
    listeners.add(fn);

    return () => listeners.delete(fn);
  },
  injectList: (newList) => {
    list = newList;

    notify();
  },
  reset: () => {
    tool.injectList([]); // use injectList because I don't wan't to be treeshaken
    stopAdding = false;
    recordClipboard = null;
  },
  setFocusedEditor: (ed) => (editor = ed),
  position: (pos) => (prevPos = pos),
  play: async () => {
    stopAdding = true;
    if (!editor) {
      return log("skipping play, no editor set");
    }

    editor.focus();

    for (let i = 0; i < list.length; i += 1) {
      if (window.debug) {
        // log(JSON.stringify(command));

        await delay(3000);
      }

      execStep(i);
    }
  },
  /**
   * Executes only one step of the macro (StepPlayer.jsx - playing step by step)
   */
  playStep: (i) => {
    stopAdding = true;
    if (!editor) {
      return log("skipping playStep, no editor set");
    }

    if (i < 0 || i >= list.length) {
      return log(`skipping playStep, no step with index ${i}`);
    }

    editor.focus();

    execStep(i);
  },
  add: (e, prevPos) => {
    // more: https://github.com/ajaxorg/ace/wiki/Embedding---API#api

    // ed().searchBox.isFocused();

    // ed().execCommand("find", {
    //   needle: "zz",
    //   wrap: true,
    //   caseSensitive: false,
    //   wholeWord: false,
    //   regExp: false,
    // });

    // editor.find("zz", {
    //   wrap: true,
    //   caseSensitive: false,
    //   wholeWord: false,
    //   regExp: false,
    // });

    if (stopAdding) {
      return log("stopAdding is active");
    }
    const {
      command: { name },
      args,
    } = e;

    log("add", e, "name:", name, "args:", args);

    switch (name) {
      case "insertstring":
        {
          let last = list.at(-1);
          if (typeof last === "string") {
            last = list.pop();
            last += args;
            list.push(last);
          } else {
            list.push(args);
          }
        }
        break;
      case "gotoleft":
      case "golineup":
      case "golinedown":
      case "gotoright":
      case "gotowordleft":
      case "gotowordright":
      case "gotolinestart":
      case "gotolineend":

      case "selectright":
      case "selectleft":
      case "selectwordleft":
      case "selectwordright":
      case "selectlineend":
      case "selectlinestart":
      case "selectup":
      case "selectdown":
      case "selecttostart":
      case "selecttoend":
      case "selectall":
      case "gotostart":
      case "gotoend":
      case "del":
      case "backspace":
        list.push([name]);
        break;
      case "findnext":
      case "findprevious":
        {
          // afterExec: search options already hold the phrase which was used by this jump
          const snapshot = needleToClipboard(lastSearchSnapshot());

          if (snapshot) {
            list.push([name, snapshot]);
          } else {
            list.push([name]);
          }
        }
        break;
      case "_delegation_typefind":
        {
          // phrase copied in this recording: reference to the clipboard instead of the fixed phrase
          const options = needleToClipboard(args);

          let step = ["_delegation_typefind", args];

          if (options.clipboard) {
            const { clipboard: flag, ...rest } = options;

            step = ["search_clipboard", rest];
          }

          // every key typed in the search box gives new event: keep only the last one
          if (isSearchStep(list.at(-1))) {
            list.pop();
          }

          list.push(step);
        }
        break;
      case "copy":
        log(`change clipboard on record >${editor.getSelectedText()}<`);
        clipboard = editor.getSelectedText();
        // copy in case if we would just paste from that point

        recordClipboard = clipboard;

        list.push([name]);
        break;
      case "cut":
        // selection is already removed here (afterExec), play will take the text from its own selection
        recordClipboard = true;

        list.push([name]);
        break;
      case "paste":
        {
          const text = typeof args === "string" ? args : args && args.text;

          const foreign =
            typeof text === "string" && text.length > 0 && recordClipboard !== true && recordClipboard !== text;

          if (foreign) {
            // copied before the recording or outside of the editor - keep the text itself
            list.push([name, { text }]);
          } else {
            list.push([name]);
          }
        }
        break;
      default:
        log(`RecordLog.js error: unhandled: ${name}`);
        break;
    }

    notify();
  },
  list: () => {
    return {
      list,
      clipboard,
    };
  },
};

window.tool = tool;

export default tool;
