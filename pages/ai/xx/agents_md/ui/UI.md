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
- that endpoint only connects to the socket and sends nothing, so the badge **doesn't start the process and doesn't
  keep it alive** - it shows the real lifecycle
- tooltip: path of the socket and how long the process lives after the last request

How long the process stays in the background: env var `AGENTS_MD_MATCHER_KEEP_ALIVE_SEC` (seconds, `.env`,
default `60`). Every request to matcher restarts the countdown. New value needs restart of the server and stop of
the running process (`../express/ENDPOINTS.md` "Matcher process").
