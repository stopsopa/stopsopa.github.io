# Test 009: watcher and lifecycle of the process

## Watcher

Matcher keeps all snippets in memory. Files of the snippets dir can change behind its back (editor, git, `mv`,
`rm -rf`), so it watches the directory and updates the state.

The process is started first (one request on an empty library), then the test changes files **by hand**
(`printf`, `mkdir`, `mv`, `rm`) - never through matcher - and asks matcher what it knows:

| change on the disk                      | expected in the state                                  |
| --------------------------------------- | ------------------------------------------------------ |
| new file `a.md`                         | its tag `one` in `tags`                                |
| new directories `new/deep` + `b.md`     | tags `one`, `two`                                      |
| `mv new moved` (directory)              | `b.md` known only as `moved/deep/b.md`                 |
| `mv a.md moved/a2.md` (file)            | known only as `moved/a2.md`                            |
| `moved/a2.md` overwritten with bad text | tag `one` gone, message in `errors` and in the log     |
| `rm -rf moved`                          | empty state, also the error is gone                    |

The watcher is asynchronous (events of the system arrive with a delay), so every check repeats its request
(max ~10 sec) until the answer is the expected one (`req_until`). Test fails when it never is.

## Lifecycle

- second instance started by hand while one runs: exits at once with code `0` (lock is taken)
- cmd `stop`: answered, then the process stops and removes its socket file
- next request: process is started again by `request.sh` (second `listening on socket` line in `out.sock.log`)
- no requests for `AGENTS_MD_MATCHER_KEEP_ALIVE_SEC` (3): the process stops itself (`idle for 3 sec` in the log, socket removed)

Slow test (~10 sec) because of the last point.
