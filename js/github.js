import "../public/preprocessed.js?github-esm";
// despite get parameter preprocessed.js will be browser cached anyway even when loading more than one. Even when mixing techniques -> CJS | ESM

import {
  all,
  get,
  has,
  getDefault,
  getThrow,
  getTrimmedThrow,
  getValidatedThrow,
  getDefaultIfInvalid,
  getIntegerDefault,
  getIntegerThrow,
  mockEnv,
} from "../public/env.js";

import addCss from "./addCss.js";

import urlwizzard from "./urlwizzard.js";

import manipulation from "./manipulation.js";

import addAnchorLinks from "./addAnchorLinks.js";

import log from "./log.js";

import doSort from "./doSort.js";

import toc from "./toc.js";

import doEval from "./doEval.js";

import scrollToHashAndHighlight from "./scrollToHashAndHighlight.js";

import buildHeader from "./buildHeader.js";

import buildFooter from "./buildFooter.js";

// <link-popup> web component: "Copy | Open link" popup for every clicked url, see js/mobileLinks/README.md
// importing is enough, the module appends <link-popup> to the end of <body>
import linkPopup from "./mobileLinks/link-popup.js";

/**
 * Project specific decision if "Copy | Open link" popup should be shown for clicked url.
 * Called for every clicked plain text url and for every clicked real <a href="http...">.
 *
 *   return true  - show popup
 *   return false - don't show
 *
 * Arguments:
 *   eventType - "click" or "hover" (mouse rests over the url). Popup shown on hover hides itself on mouse out
 *   url       - url found under the pointer (or href of clicked <a>)
 *   element   - deepest clicked element
 *   anchor    - clicked real <a href="http..."> or null when url was found in plain text
 *   event     - original click event, event.preventDefault() stops navigation of <a>
 *   rect      - box of the clicked url (viewport coordinates)
 *
 * Examples:
 *   if (anchor) { event.preventDefault(); return true; } // popup instead of navigation for real links
 *   if (element.closest(".no-link-popup")) return false; // switch off for part of the page
 *   if (!element.closest(".ace_editor")) return false;   // only in ACE editors
 *
 * Current logic is the same as default of the component (when no filter is defined):
 * show for urls in plain text, don't show for real <a> (they just navigate).
 *
 * UPDATE: now the popup is shown only on hover (for plain text urls and for real <a>),
 * click never shows it and event.preventDefault() is never called - click on <a> always just navigates.
 * Exclusions below only decide where the popup is not shown.
 */
linkPopup().filter = ({ eventType, url, element, anchor, event, rect }) => {
  // popup only on hover, click is never touched (no event.preventDefault())
  if (eventType !== "hover") {
    return false;
  }

  // <div data-no-link-popup> switches the popup off for that element and everything inside of it
  if (element.closest("[data-no-link-popup]")) {
    // if (element.closest("[data-no-link-popup]") || element.matches('[data-no-link-popup]')) {
    return false;
  }

  // that is to skip links in the menus
  if (element.closest("ul[data-do-sort]")) {
    return false;
  }

  // links in table of contents
  // links are not inside <h1 id="table-of-contents"> but in the <ul> right after it: div.cards.toc > h1#table-of-contents + ul
  // (not using .closest(".toc") because on some pages div.cards.toc wraps the rest of the page content too)
  if (element.closest(`[id="table-of-contents"] + ul`)) {
    return false;
  }

  // console.log({
  //   url,
  //   element,
  //   anchor,
  //   event,
  //   rect,
  // });

  // not excluded above: show on hover, for plain text urls and for real <a>
  return true;
};

import doace from "./doace.js";

/**
 * Animated git graph growing on the left side of every page, it replaced static /img/tree-top.crf15.avif.
 * Styles are in css/main.css (.site-git-graph), settings can be tried out on /pages/img/background/background.html
 *
 * Has to be called when the page has its final layout and scroll position: graph starts from the bottom of the viewport.
 * It is only a decoration, so when it fails the rest of the page has to work: import is dynamic and errors are only logged.
 *
 * Opt out: <body no-git-graph>
 */
async function mountGitGraph() {
  if (
    document.body.hasAttribute("no-git-graph") ||
    document.body.hasAttribute("no-main-css") ||
    !document.querySelector("body > .body")
  ) {
    return;
  }

  // the same breakpoint as in css/main.css, on smaller screens there is no space for the graph
  const desktop = window.matchMedia("(min-width: 1200px)");

  if (!desktop.matches) {
    await new Promise((resolve) => desktop.addEventListener("change", resolve, { once: true }));
  }

  try {
    const { default: gitGraphBackground } = await import("/pages/img/background/gitGraphBackground.js");

    const container = document.createElement("div");
    container.className = "site-git-graph";
    container.setAttribute("aria-hidden", "true");
    document.body.prepend(container);

    gitGraphBackground(container, {
      seed: Math.floor(Math.random() * 2 ** 32), // constant number: the same tree every time
      speed: 4.5, // rows per second
      loopRows: 0, // 0 - random without end, n - the same pattern every n rows
      topOffset: 79, // px to keep free under the top of the viewport
      maxLanes: 5,
      laneGap: 11,
      rowGap: 13,
      lineWidth: 2,
      dotRadius: 3.5,
    });
  } catch (e) {
    log.red("gitGraph", `can't mount git graph background: ${e}`);
  }
}

window.ppp = {
  all,
  get,
  has,
  getDefault,
  getThrow,
  getTrimmedThrow,
  getValidatedThrow,
  getDefaultIfInvalid,
  getIntegerDefault,
  getIntegerThrow,
};

window.manipulation = manipulation;

window.log = log;

var github = (function (def) {
  let host = def;
  var user = host.replace(/^(.*)\.github\.io$/, "$1");
  // log('user', user)
  let path = location.pathname;
  if (/\/$/.test(path)) {
    path += "/index.html";
  }
  const templateRegex = /^(.*)\.rendered\.html$/;
  // log("path", path);
  if (templateRegex.test(path)) {
    path = path.replace(templateRegex, "$1.template.html");
  }
  // log("path", path);
  var github = `//github.com/${user}/${user}.github.io/edit/master${path}`;
  // log("github", github);
  return github;
})("stopsopa.github.io");

(function () {
  let found;
  try {
    found = Boolean(document.body);
  } catch (e) {}

  if (!found) {
    document.write(
      `<h1 style="color: red; position: fixed; top: 30%; background-color: white;">Can't find document.body - it probably means that /github.js is loaded in &lt;head> instead at the end of &lt;body></h1>`
    );
  }
})();

/**
 * Main mounting point in global scope
 */
window.sasync = {
  loaded: {},
};

// load common css and js

(function () {
  // <link rel="stylesheet" href="../../css/normalize.css">

  [
    "/css/normalize.css",
    document.body.hasAttribute("no-main-css") ? "" : "/css/main.css",
    "/noprettier/vanilla-tabs.css",
    "//fonts.googleapis.com/css?family=Open+Sans:300,400,500,700,900",
  ]
    .filter(Boolean)
    .forEach(function (u) {
      // https://stackoverflow.com/a/524721
      var head = document.head || document.getElementsByTagName("head")[0],
        style = document.createElement("link");

      // style.type = 'text/css';

      style.setAttribute("rel", "stylesheet");

      style.setAttribute("href", u);

      head.appendChild(style);
    });

  log.blue("executed", "adding extra styles");
})();

(function () {
  var tmp = document.createElement("div");

  tmp.innerHTML =
    '\
          <!-- generated by: https://www.favicon-generator.org/ -->\
          <!-- generated by: https://realfavicongenerator.net/favicon_result?file_id=p1e6ljeig5qc41s3r1s418k41qv86#.XqKd1NNKgxw -->\
          <link rel="apple-touch-icon" sizes="57x57" href="/apple-icon-57x57.png?">\
          <link rel="apple-touch-icon" sizes="60x60" href="/apple-icon-60x60.png?">\
          <link rel="apple-touch-icon" sizes="72x72" href="/apple-icon-72x72.png?">\
          <link rel="apple-touch-icon" sizes="76x76" href="/apple-icon-76x76.png?">\
          <link rel="apple-touch-icon" sizes="114x114" href="/apple-icon-114x114.png?">\
          <link rel="apple-touch-icon" sizes="120x120" href="/apple-icon-120x120.png?">\
          <link rel="apple-touch-icon" sizes="144x144" href="/apple-icon-144x144.png?">\
          <link rel="apple-touch-icon" sizes="152x152" href="/apple-icon-152x152.png?">\
          <link rel="apple-touch-icon" sizes="180x180" href="/apple-icon-180x180.png?">\
          <link rel="icon" type="image/png" sizes="192x192"  href="/android-icon-192x192.png?">\
          <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png?">\
          <link rel="icon" type="image/png" sizes="96x96" href="/favicon-96x96.png?">\
          <link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png?">\
          <link rel="manifest" href="/manifest.json">\
          <link rel="manifest" href="/site.webmanifest">\
          <link rel="mask-icon" href="/safari-pinned-tab.svg" color="#5bbad5">\
          <meta name="msapplication-TileColor" content="#ffffff">\
          <meta name="msapplication-TileImage" content="/ms-icon-144x144.png?">\
          <meta name="theme-color" content="#ffffff">\
          <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">\
      ';

  var h = document.getElementsByTagName("head")[0];

  Array.prototype.slice.call(tmp.children).forEach(function (e) {
    manipulation.append(h, e);
  });

  log.blue("DOMContentLoaded", "setting favicon", "[triggered in github.js]");
})();

// edit & profile ribbons
(function () {
  // https://github.com/stopsopa/stopsopa.github.io/edit/master/demos/jquery.elkanatooltip/katownik.html
  // https://stopsopa.github.io/
  // user stopsopa
  // path /pages/css-grid/index.html

  window.isDevEnvironment = location.port !== "";

  log.green("defined", "window.github - link of edit page on github: " + github);

  document.body.hasAttribute("nogithublink") ||
    (function () {
      var div = document.createElement("div");

      div.classList.add("github-link");
      div.setAttribute("data-no-link-popup", "");

      manipulation.append(document.body, div);

      var a = document.createElement("a");

      a.innerText = "edit";

      a.setAttribute("href", github);

      manipulation.append(div, a);

      addCss(`
body .github-link {
    top: 0;
    right: 0;
    height: 47px;
    width: 47px;
    position: absolute;
    overflow: hidden;
}
body .github-link > a {
    border: 1px solid #2d2d2d;
    top: 7px;
    right: -18px;
    position: absolute;
    transform: rotate(45deg);
    padding-left: 20px;
    padding-right: 20px;
    color: white;
    text-decoration: none;
    background-color: #2d2d2d;
}
body .github-link > a:hover {
    cursor: pointer;
    color: #2d2d2d;
    background-color: white;
}
            `);

      log.blue("ribbon link", "adding edit ribbon link", "[triggered in github.js]");
    })();

  document.body.hasAttribute("nogithublink") ||
    (function () {
      var div = document.createElement("div");
      div.classList.add("github-menu");
      manipulation.append(document.body, div);
      addCss(`
body .github-menu {
  position: absolute;
  left: 2px;
  background-color: white;
  top: 2px;
  /* z-index here creates the stacking context: z-index of .list inside counts only within this element,
     so this value decides what the opened list covers. ACE editor has layers up to z-index 99 (gutter, search box) */
  z-index: 100;
  & > * {
    border: 1px solid #2d2d2d;
  }
  &:hover {
    .list {
      display: block;
    }
    .burger {
      display: none;
    }
  }
  .list {
    display: none;
    padding: 3px 3px; 
    a {
      display: block;
      text-decoration: none;
      padding: 3px 5px;
      &:hover {
        text-decoration: underline;
        background-color:#2d2d2d;
        color: white;
      }
    }
  }
  .burger {
    width: 20px;
    height: 20px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    padding: 3px 3px; 
    box-sizing: border-box;
    cursor: pointer;
    flex-shrink: 0;
  }
  .burger span {
    height: 3px;
    background-color: #333;
    border-radius: 2px;
    width: 100%;
  }
}
            `);

      div.innerHTML = `
  <div class="burger">
    <span></span>
    <span></span>
    <span></span>
  </div>
  <div class="list" data-no-link-popup style="z-index: 1000">
  <a href="//github.com/stopsopa">github.com/stopsopa</a>
  <a href="//github.com/stopsopa/stopsopa.github.io">github.com/stopsopa/stopsopa.github.io</a>
  <a href="//github.com/stopsopa/stopsopa.github.io/actions">Actions</a>
  <a href="//github.com/stopsopa/stopsopa.github.io/blob/master/README.md#toc">TOC</a>
  <a href="//github.com/stopsopa/stopsopa.github.io/blob/master/README.md#template">Template</a>
  <a href="/pages/services/encryptor/index.rendered.html">Encryptor</a>
  <a href="https://stopsopa.github.io/skills/">Skills</a>
  <a href="${github.replace(/\/edit\//, "/blob/")}">View</a>
  <hr />  
  <a href="https://stopsopa.github.io.local:4339/index.html">Local</a>  
  </div>
`;

      log.blue("top menu", "adding edit ribbon link", "[triggered in github.js]");
    })();

  document.body.hasAttribute("noprofileribbon") ||
    (function () {
      var a = document.createElement("a");

      a.classList.add("github-profile");
      a.setAttribute("data-no-link-popup", "");

      a.innerText = "profile";

      a.setAttribute("href", "//github.com/stopsopa?tab=repositories");

      manipulation.append(document.body, a);

      addCss(`
body .github-profile {
    border: 1px solid #2d2d2d;
    top: 11px;
    left: -34px;
    position: absolute;
    transform: rotate(-38deg);
    padding-left: 38px;
    padding-right: 38px;
    color: white;
    text-decoration: none;
    background-color: #2d2d2d;
    font-size: 15px;
    padding-bottom: 2px;
    padding-top: 2px;
}
body .github-profile:hover {
    cursor: pointer;
    color: #2d2d2d;
    background-color: white;
}
            `);

      log.blue("DOMContentLoaded", "adding profile ribbon link", "[triggered in github.js]");
    })();

  if (window.isDevEnvironment) {
    // for some reason (maybe due to /etc/hosts record to handle local server from domain http://stopsopa.github.io.local/
    // there is huge delay in the locahost server request from the browser
    // The idea behind pinging it every few seconds is to maybe somehow keep local dns cache fresh
    setInterval(() => {
      var xhr = new XMLHttpRequest();
      xhr.open("GET", "/ping");
      xhr.send();
    }, 5000);
  }
})();

(async function () {
  async function loadJs(name, url, test) {
    return new Promise((resolve, reject) => {
      if (typeof test !== "function") {
        throw new Error("loadJs error: test should be a function for " + name + " async loader");
      }

      if (typeof url !== "string") {
        throw new Error("loadJs error: url should be a string for " + name + " async loader");
      }

      // https://stackoverflow.com/a/524721
      var head = document.head || document.getElementsByTagName("head")[0],
        script = document.createElement("script");

      var handler = setInterval(function () {
        if (test()) {
          clearInterval(handler);

          log.yellow("loadJs", `${name} loaded`);

          resolve();
        }
      }, 100);

      script.setAttribute("src", url);

      head.appendChild(script);
    });
  }

  try {
    await loadJs("preprocessed.js", "/public/preprocessed.js?cjs-github", function () {
      // despite get parameter preprocessed.js will be browser cached anyway even when loading more than one. Even when mixing techniques -> CJS | ESM
      try {
        return typeof window?.process?.env === "object";
      } catch (e) {
        return false;
      }
    });

    console.log("setting mockEnv(window.process.env) after loading preprocessed.js", window.process.env);
    mockEnv(window.process.env);

    if (Object.keys(all() || {}).length === 0) {
      throw new Error(`js/github.js error: all() can't return 0 - load preprocessed.js first`);
    }

    await loadJs("polyfill", "/noprettier/polyfill.js", function () {
      try {
        return window.sasync.loaded.polyfill_js;
      } catch (e) {
        return false;
      }
    });

    await Promise.all([
      loadJs("vanilla-tabs.js", "/noprettier/vanilla-tabs.js", function () {
        try {
          return typeof window.vanillaTabs === "object";
        } catch (e) {
          return false;
        }
      }),
      // loadJs("permalink", "/noprettier/permalink-my.js", function () {
      //   try {
      //     return typeof window.sasync.loaded.mountpermalink === "function";
      //   } catch (e) {
      //     return false;
      //   }
      // }),
      loadJs("AnchorJS", "/noprettier/anchor.min.js", function () {
        try {
          return typeof window.AnchorJS == "function";
        } catch (e) {
          return false;
        }
      }),
      loadJs("lodash", "/noprettier/lodash-4.17.10.js", function () {
        try {
          return typeof _.VERSION === "string";
        } catch (e) {}
        return false;
      }),
      loadJs("ace", "/noprettier/ace/ace-builds-1.5.0/src-min-noconflict/ace.js", function () {
        // how to use: https://ace.c9.io/#nav=howto
        try {
          return typeof window.ace.edit === "function";
        } catch (e) {}
        return false;
      }),
    ]);

    await loadJs(
      "ace extension ext-linking",
      "/noprettier/ace/ace-builds-1.5.0/src-min-noconflict/ext-linking.js",
      function () {
        try {
          return true;
          return window.sasync.loaded.polyfill_js;
        } catch (e) {
          return false;
        }
      }
    );

    if (!/^https?:\/\//.test(getThrow("GITHUB_SOURCES_PREFIX"))) {
      throw new Error(`GITHUB_SOURCES_PREFIX env var is not defined or invalid`);
    }

    log.blue("Promise.all loadJs loaded");

    await buildHeader();

    await buildFooter();

    // await window.sasync.loaded.mountpermalink();

    await addAnchorLinks();

    await toc();

    await doSort();

    await urlwizzard();

    // replace sha384.sh:: markers with real hashes - only in dev mode (local server.ts),
    // on production .github/sha384.sh already replaced them during the build, see .github/sha384.md
    // dev mode: hostname is different than PROD_HOSTNAME from .env (exposed through envprocessor)
    const prodHostname = get("PROD_HOSTNAME");

    const isDevMode = typeof prodHostname === "string" && prodHostname !== "" && location.hostname !== prodHostname;

    if (isDevMode && document.documentElement.innerHTML.includes("sha384.sh" + "::")) {
      try {
        const { default: sha384 } = await import("/sha384/browser.js");

        const replaced = await sha384();

        log.green("sha384", `replaced ${replaced} sha384.sh marker(s)`);
      } catch (e) {
        log.red("sha384", `can't process sha384.sh markers: ${e}`);
      }
    }

    if (typeof window.beforeAceEventPromise === "function") {
      log.blue("executed", "window.doace() waiting for window.beforeAceEventPromise() found");

      await window.beforeAceEventPromise();
    } else {
      log.blue("executed", "window.doace() waiting for window.beforeAceEventPromise() NOT found");
    }

    const unbind = vanillaTabs.bind();
    vanillaTabs.active({
      onChange: async (e) => {
        console.log("vanillaTabs.active(onChange)", e);

        doEval();

        await doace();
      },
    });

    doEval();

    await doace();

    await scrollToHashAndHighlight();

    // deliberately without await: on small screens it waits until the window gets wider
    mountGitGraph();

    window.githubJsReady = true;

    const preexisting = window.allLoaded;
    window.allLoaded = {
      push: function (trigger) {
        console.log("Internal: run my function");
        trigger();
      },
    };
    if (Array.isArray(preexisting)) {
      preexisting.forEach(function (trigger) {
        window.allLoaded.push(trigger);
      });
    }

    log.blue(
      "DOMContentLoaded",
      "window.doace [triggered in github.js] -> window.githubJsReady = true defined (see snippet how to handle it next to this log)"
    );

    // (async function () {
    //   await new Promise((resolve) => {
    //     (function repeat() {
    //       if (window.githubJsReady) {
    //         resolve();
    //       } else {
    //         setTimeout(repeat, 50);
    //       }
    //     })();
    //   });

    //   log("do yours stuff");
    // })();
  } catch (e) {
    log.red(
      "GLOBAL CATCH ERROR: ",
      JSON.stringify(
        {
          message: e.message,
          stack: e.stack.split("\n"),
        },
        null,
        4
      )
    );
  }
})();

log.gray("finished loading", "github.js");
