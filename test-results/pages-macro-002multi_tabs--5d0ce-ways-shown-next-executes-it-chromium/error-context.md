# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: pages/macro/002multi_tabs/002multi_tabs.stepper.e2e.js >> adeeditor makro >> step by step: next step is always shown, next executes it
- Location: pages/macro/002multi_tabs/002multi_tabs.stepper.e2e.js:17:3

# Error details

```
Error: expect(received).toEqual(expected) // deep equality

Expected: 10
Received: 25
```

# Page snapshot

```yaml
- generic [ref=e1]:
  - generic [ref=e3]:
    - generic [ref=e4]:
      - generic [ref=e6]:
        - button "record" [ref=e7] [cursor=pointer]
        - generic [ref=e8]:
          - button "play" [ref=e9] [cursor=pointer]
          - button "step by step" [active] [pressed] [ref=e10] [cursor=pointer]
        - button "show steps" [ref=e11] [cursor=pointer]
      - generic [ref=e12]:
        - generic [ref=e14] [cursor=pointer]: +
        - button "one ► ▤" [ref=e15] [cursor=pointer]:
          - generic [ref=e16]: one
          - generic [ref=e17]:
            - generic [ref=e18]: ►
            - generic [ref=e19]: ▤
        - button "two ► ▤" [ref=e20] [cursor=pointer]:
          - generic [ref=e21]: two
          - generic [ref=e22]:
            - generic [ref=e23]: ►
            - generic [ref=e24]: ▤
        - button "three ► ▤" [ref=e25] [cursor=pointer]:
          - generic [ref=e26]: three
          - generic [ref=e27]:
            - generic [ref=e28]: ►
            - generic [ref=e29]: ▤
      - status [ref=e30]
    - generic [ref=e34]:
      - generic [ref=e35]:
        - generic [ref=e36]:
          - text: "lang:"
          - combobox "lang:" [ref=e37]:
            - option "csharp"
            - option "css"
            - option "dockerfile"
            - option "golang"
            - option "groovy"
            - option "html"
            - option "java"
            - option "javascript" [selected]
            - option "json"
            - option "json5"
            - option "less"
            - option "lua"
            - option "markdown"
            - option "mysql"
            - option "php"
            - option "python"
            - option "rust"
            - option "scss"
            - option "sh"
            - option "sql"
            - option "sqlserver"
            - option "svg"
            - option "typescript"
            - option "xml"
            - option "yaml"
        - generic [ref=e38]:
          - text: "wrap:"
          - checkbox "wrap:" [ref=e39]
      - generic [ref=e40]:
        - textbox [ref=e41]: aaa abc ujm ddd ujm yhn hhh ol end ghj aaa
        - generic [ref=e43]:
          - generic [ref=e44]: "1"
          - generic [ref=e45]: "2"
          - generic [ref=e46]: "3"
          - generic [ref=e47]: "4"
          - generic [ref=e48]: "5"
          - generic [ref=e49]: "6"
          - generic [ref=e50]: "7"
          - generic [ref=e51]: "8"
        - generic [ref=e53]:
          - generic:
            - generic: aaa·abc·ujm·ddd·ujm·yhn·hhh·ol·end·ghj·aaa¬
            - generic: bbb·abc·ujm·ddd·ujm·yhn·ol·end·ghj·bbb¬
            - generic: ccc·ujm·ddd·ujm·yhn·ol·end·ghj·ccc¬
            - generic: ddd·abc·ujm·ujm·ol·yhn·end·ghj·ddd¬
            - generic: eee·ujm·ol··ujm·yhn·ghj·eee¬
            - generic: ¬
            - generic: zzz·abc·ujm·ddd··ujm·yhn·ol·end·ghj·¬
            - generic: ¶
  - heading "Anchor For testing play mode" [level=3] [ref=e54]:
    - link "Anchor" [ref=e55] [cursor=pointer]:
      - /url: "#for-testing-play-mode"
      - text: 
    - text: For testing play mode
  - generic [ref=e56]: Find Ctrl-F Command-F Replace Ctrl-H Command-Option-F Find next Ctrl-K Command-G Find previous Ctrl-Shift-K Command-Shift-G
  - link "https://github.com/ajaxorg/ace/wiki/Default-Keyboard-Shortcuts" [ref=e57] [cursor=pointer]:
    - /url: https://github.com/ajaxorg/ace/wiki/Default-Keyboard-Shortcuts
  - generic [ref=e58]:
    - generic [ref=e59]:
      - button "next" [ref=e60] [cursor=pointer]
      - button "restart" [ref=e61] [cursor=pointer]
      - generic [ref=e62]: step 1 of 4
    - generic [ref=e63]: "[\"gotowordright\"]"
    - generic [ref=e64]:
      - generic [ref=e65]:
        - generic [ref=e66]: "1"
        - text: "[\"gotowordright\"]"
      - generic [ref=e67]:
        - generic [ref=e68]: "2"
        - text: "\"-\""
      - generic [ref=e69]:
        - generic [ref=e70]: "3"
        - text: "[\"gotolineend\"]"
      - generic [ref=e71]:
        - generic [ref=e72]: "4"
        - text: "\"+\""
```

# Test source

```ts
  1   | // const { test, expect } = require("@playwright/test");
  2   | import { test, expect } from "@playwright/test";
  3   | 
  4   | /**
  5   |  * /bin/bash playwright.sh
  6   |  * PWDEBUG=1 /bin/bash playwright.sh
  7   |  * /bin/bash playwright.sh --target docker
  8   |  */
  9   | 
  10  | import text from "./sampleText.js";
  11  | 
  12  | test.describe("adeeditor makro", () => {
  13  |   /**
  14  |    * Window in the top right corner (StepPlayer.jsx), opened with the right button of the group [ play | step by step ].
  15  |    * Step which is about to be executed is always highlighted, button "next" executes it and highlights following one.
  16  |    */
  17  |   test("step by step: next step is always shown, next executes it", async ({ page }) => {
  18  |     await page.goto(`/pages/macro/002multi_tabs/index.html?clicksecure`);
  19  | 
  20  |     const makro = [["gotowordright"], "-", ["gotolineend"], "+"];
  21  | 
  22  |     await page.evaluate(
  23  |       ({ data, makro }) => {
  24  |         return new Promise((resolve) => {
  25  |           (function execute() {
  26  |             try {
  27  |               const editor = window.editors.one.editor;
  28  | 
  29  |               editor.setValue(data);
  30  | 
  31  |               editor.selection.moveTo(0, 0);
  32  | 
  33  |               tool.injectList(makro);
  34  | 
  35  |               resolve(true);
  36  |             } catch (e) {
  37  |               setTimeout(() => execute(), 100);
  38  |             }
  39  |           })();
  40  |         });
  41  |       },
  42  |       { data: text, makro }
  43  |     );
  44  | 
  45  |     await page.keyboard.press("Meta+J"); // to focus on first ace editor
  46  | 
  47  |     const firstLine = () => page.evaluate(() => window.editors.one.editor.session.getLine(0));
  48  | 
  49  |     const cursor = () => page.evaluate(() => window.editors.one.editor.getCursorPosition());
  50  | 
  51  |     const box = page.getByTestId("macro-stepper-box");
  52  | 
  53  |     const next = page.getByTestId("macro-stepper-next");
  54  | 
  55  |     const rows = page.getByTestId("macro-stepper-step");
  56  | 
  57  |     const current = page.getByTestId("macro-stepper-current");
  58  | 
  59  |     const counter = page.getByTestId("macro-stepper-counter");
  60  | 
  61  |     const states = () => rows.evaluateAll((list) => list.map((row) => row.getAttribute("data-state")));
  62  | 
  63  |     await expect(box).toHaveCount(0); // closed by default
  64  | 
  65  |     await page.getByTestId("macro-stepper-toggle").click();
  66  | 
  67  |     await expect(box).toBeVisible();
  68  | 
  69  |     await expect(box).toHaveCSS("position", "fixed");
  70  | 
  71  |     // top right corner of the viewport
  72  |     const viewport = page.viewportSize();
  73  | 
  74  |     const position = await box.boundingBox();
  75  | 
  76  |     expect(Math.round(position.y)).toEqual(10);
  77  | 
> 78  |     expect(Math.round(viewport.width - (position.x + position.width))).toEqual(10);
      |                                                                        ^ Error: expect(received).toEqual(expected) // deep equality
  79  | 
  80  |     await expect(rows).toHaveCount(4);
  81  | 
  82  |     await expect(counter).toHaveText("step 1 of 4");
  83  | 
  84  |     // step which is about to be executed is always shown
  85  |     expect(await states()).toEqual(["next", "waiting", "waiting", "waiting"]);
  86  | 
  87  |     await expect(current).toHaveText('["gotowordright"]');
  88  | 
  89  |     expect(await cursor()).toEqual({ row: 0, column: 0 });
  90  | 
  91  |     // press: executes it and shows the following one
  92  |     await next.click();
  93  | 
  94  |     expect(await states()).toEqual(["done", "next", "waiting", "waiting"]);
  95  | 
  96  |     await expect(current).toHaveText('"-"');
  97  | 
  98  |     await expect(counter).toHaveText("step 2 of 4");
  99  | 
  100 |     expect(await cursor()).toEqual({ row: 0, column: 3 });
  101 | 
  102 |     expect(await firstLine()).toEqual("aaa abc ujm ddd ujm yhn hhh ol end ghj aaa");
  103 | 
  104 |     await next.click();
  105 | 
  106 |     expect(await states()).toEqual(["done", "done", "next", "waiting"]);
  107 | 
  108 |     await expect(current).toHaveText('["gotolineend"]');
  109 | 
  110 |     expect(await firstLine()).toEqual("aaa- abc ujm ddd ujm yhn hhh ol end ghj aaa");
  111 | 
  112 |     await next.click();
  113 | 
  114 |     expect(await states()).toEqual(["done", "done", "done", "next"]);
  115 | 
  116 |     expect(await firstLine()).toEqual("aaa- abc ujm ddd ujm yhn hhh ol end ghj aaa");
  117 | 
  118 |     await next.click();
  119 | 
  120 |     expect(await firstLine()).toEqual("aaa- abc ujm ddd ujm yhn hhh ol end ghj aaa+");
  121 | 
  122 |     // after the last step it starts from the beginning
  123 |     expect(await states()).toEqual(["next", "waiting", "waiting", "waiting"]);
  124 | 
  125 |     await expect(counter).toHaveText("step 1 of 4");
  126 | 
  127 |     // restart: back to the first step
  128 |     await next.click();
  129 | 
  130 |     expect(await states()).toEqual(["done", "next", "waiting", "waiting"]);
  131 | 
  132 |     await page.getByTestId("macro-stepper-restart").click();
  133 | 
  134 |     expect(await states()).toEqual(["next", "waiting", "waiting", "waiting"]);
  135 | 
  136 |     // "play" (left button of the group) still executes the whole macro
  137 |     await page.evaluate(() => window.editors.one.editor.selection.moveTo(1, 0));
  138 | 
  139 |     await page.getByTestId("macro-play").click();
  140 | 
  141 |     const secondLine = await page.evaluate(() => window.editors.one.editor.session.getLine(1));
  142 | 
  143 |     expect(secondLine).toEqual("bbb- abc ujm ddd ujm yhn ol end ghj bbb+");
  144 |   });
  145 | });
  146 | 
```