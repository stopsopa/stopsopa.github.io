# agents_md UI

UI for the `/agents_md/...` endpoints of the local dev server (`../express/ENDPOINTS.md`).
Open `/pages/ai/xx/agents_md/ui/index.html` on the dev server.
Entry: `agents_md.entry.tsx` (bundled to `/dist/agents_md.entry.bundle.js` + `.css`).

## Status of the matcher process

Badge above the tabs (`MatcherStatus.tsx` + `MatcherStatus.css`, `data-testid="agents-md-matcher-status"`):
is the matcher process (`../matcher/MATCHER.md` "Process") running in the background right now.

| badge                     | meaning                                                                           |
| ------------------------- | --------------------------------------------------------------------------------- |
| green, `matcher: running` | process listens on `AGENTS_MD_MATCHER_SOCKET`, snippets are in its memory         |
| grey, `matcher: stopped`  | nobody listens. Not a problem: the next request of any tab starts it (a bit slow) |
| red, `status unknown`     | endpoint failed (server down, `AGENTS_MD_MATCHER_SOCKET` not set) - see tooltip   |

- asks `GET /agents_md/matcher/status` every 3 sec (`POLL_MS`)
- that endpoint sends `{"type":"status"}` to the process - the only message which doesn't restart its countdown,
  so the badge **doesn't start the process and doesn't keep it alive** - it shows the real lifecycle
- running: countdown to the idle stop next to it (`matcher: running, stops in 4 min 12 sec`) - `left_sec` of the
  endpoint, counted down in the browser between the polls. Any request of a tab sets it back to the full time.
- tooltip: path of the socket and how long the process lives after the last request
- click: modal (`/lib/popover/PopoverModal.tsx` + `modal.js`, copied from the `popover-react-modal-dialog` skill) with a command
  for the terminal to watch the process, `Copy` button:

  ```bash
  watch -n 1 "ps -axo pid,rss,etime,command | grep '[/]abs/path/.../matcher/target/release/matcher' | awk '{printf \"pid %s   mem %.1f MB   up %s   %s\n\", \$1, \$2/1024, \$3, \$4}'"
  # pid 48606   mem 3.2 MB   up 00:12   /abs/path/.../matcher/target/release/matcher
  ```

  (memory = rss of the process in MB, `up` = how long it lives. `[/]`: grep doesn't find itself. `watch` on macOS: `brew install watch`)

How long the process stays in the background: env var `AGENTS_MD_MATCHER_KEEP_ALIVE_SEC` (seconds, `.env`,
default `60`). Every request to matcher restarts the countdown. New value needs restart of the server and stop of
the running process (`../express/ENDPOINTS.md` "Matcher process").
