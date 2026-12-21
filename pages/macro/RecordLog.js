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
 * Shapes of recorded steps which carry a snapshot taken at record time:
 *   ["findnext", { needle, wrap, caseSensitive, wholeWord, regExp }]
 *   ["findprevious", { ...same }]
 *     cmd+g / cmd+shift+g: phrase might have been searched before record was switched on,
 *     so there is no "_delegation_typefind" in the list to look for - last search of the editor is stored in the step
 *   ["paste", { text }]
 *     paste of something what was copied before recording (or outside of the editor) - fixed text.
 *     Plain ["paste"] means: there was copy/cut earlier in this recording, so paste what play copied (dynamic)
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

function hasCopyOrCut(steps) {
  return steps.some((x) => Array.isArray(x) && (x[0] === "copy" || x[0] === "cut"));
}

const tool = {
  injectList: (newList) => {
    list = newList;
  },
  reset: () => {
    tool.injectList([]); // use injectList because I don't wan't to be treeshaken
    stopAdding = false;
  },
  setFocusedEditor: (ed) => (editor = ed),
  position: (pos) => (prevPos = pos),
  play: async () => {
    stopAdding = true;
    if (!editor) {
      return log("skipping play, no editor set");
    }

    editor.focus();

    for (let [i, command] of list.entries()) {
      if (window.debug) {
        // log(JSON.stringify(command));

        await delay(3000);
      }
      if (typeof command === "string") {
        // log(`typing >${command}<`);
        Array.from(command).forEach((letter) => {
          // log(`letter >${letter}<`);
          editor.execCommand("insertstring", letter);
        });
      } else {
        switch (command[0]) {
          case "_delegation_typefind":
            {
              const { needle, ...rest } = command[1];
              // log("triggering find", JSON.stringify([needle, rest]));

              // editor.execCommand("find", command[1]);
              editor.find(needle, rest);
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

              const lastFindType = slice.find((x) => Array.isArray(x) && x[0] === "_delegation_typefind");

              // log(`findnext`, JSON.stringify(lastFindType, null, 4));

              // snapshot from the record time first, then last typed search from the list
              const options = command[1] || (lastFindType && lastFindType[1]);

              if (options) {
                const { needle, ...rest } = options;

                editor.find(needle, { ...rest, skipCurrent: true, backwards });
              } else {
                // nothing known - let editor use its own last search
                editor.execCommand(command[0]);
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
          const snapshot = lastSearchSnapshot();

          if (snapshot) {
            list.push([name, snapshot]);
          } else {
            list.push([name]);
          }
        }
        break;
      case "_delegation_typefind":
        {
          let last = list.at(-1);
          if (Array.isArray(last) && last[0] === "_delegation_typefind") {
            log("last is _delegation_typefind", last, "args", args);
            last = list.pop();
            last = ["_delegation_typefind", args];
            list.push(last);
          } else {
            log("last is NOT _delegation_typefind", last, "args", args);
            list.push(["_delegation_typefind", args]);
          }
        }
        break;
      case "copy":
        log(`change clipboard on record >${editor.getSelectedText()}<`);
        clipboard = editor.getSelectedText();
        // copy in case if we would just paste from that point

        list.push([name]);
        break;
      case "cut":
        // selection is already removed here (afterExec), play will take the text from its own selection
        list.push([name]);
        break;
      case "paste":
        if (hasCopyOrCut(list)) {
          list.push([name]);
        } else {
          // copied before the recording or outside of the editor - keep the text itself
          const text = typeof args === "string" ? args : args && args.text;

          if (typeof text === "string" && text.length > 0) {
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
