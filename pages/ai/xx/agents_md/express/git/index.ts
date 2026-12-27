/**
 * Git of the AGENTS_MD_STORAGE repository (snippets, projects, config.json of agents_md live there) for the UI:
 * which files changed, what changed in each of them, stage / unstage whole files, commit, pull, push, history of
 * the current branch (other branches are never shown).
 * Used by ../index.ts: router.use(gitRouter), so paths here are relative to /agents_md.
 *
 * Why: every change made through the UI lands in another repository (AGENTS_MD_STORAGE). Without this it has to be
 * reviewed and committed in a terminal there. The UI side: ../../ui/GitChanges.tsx (button next to the header).
 *
 *   GET  /agents_md/git/status
 *     -> {"dir": "/abs/repo", "branch": "master", "upstream": "origin/master", "ahead": 2, "behind": 0,
 *         "head": "<hash>", "upstream_head": "<hash>", "files": [
 *          {"file": "snippets/a.md", "orig": null, "index": "M", "worktree": " ", "staged": true, "unstaged": false,
 *           "untracked": false}, ...]}
 *     upstream, upstream_head: null when the branch has no upstream, head: null before the first commit.
 *     ahead / behind: against the remote as it was on the last fetch / pull / push (status never uses the network)
 *   GET  /agents_md/git/diff?file=snippets/a.md&side=staged|unstaged
 *     -> {"file": "...", "side": "staged", "original": "...", "modified": "...", "binary": false}
 *   POST /agents_md/git/stage    {"files": ["snippets/a.md"]}   -> status (as GET /git/status)
 *   POST /agents_md/git/unstage  {"files": ["snippets/a.md"]}   -> status
 *   POST /agents_md/git/commit   {"message": "..."}             -> {"output": "...", ...status}
 *   POST /agents_md/git/discard  {"files": ["a.md"], "side": "unstaged"|"staged"} -> status
 *     throws away changes of whole files - can't be undone (the UI asks with a popconfirm first):
 *       unstaged: untracked file is deleted from disk, tracked one gets the content of the index back
 *                 (`git restore --worktree`), what is staged stays
 *       staged:   file goes back to HEAD in index and on disk (`git restore --source=HEAD --staged --worktree`),
 *                 a file which is not in HEAD (added) is removed from index and from disk,
 *                 renamed: old path comes back, new one is removed
 *
 *   GET  /agents_md/git/history
 *     -> {"commits": [{"hash": "...", "short": "3cec96b", "author": "...", "date": "2026-12-16T10:00:00+01:00",
 *          "subject": "fix", "where": "both"|"local"|"remote"}, ...], "limit": 200}
 *     commits of the current branch and of its upstream, the newest first. where: "local" = not pushed yet,
 *     "remote" = not pulled yet
 *   POST /agents_md/git/fetch    -> status. Asks the remote where it is now (nothing to do without upstream)
 *   POST /agents_md/git/pull     -> {"output": "...", ...status}
 *   POST /agents_md/git/push     -> {"output": "...", ...status}
 *
 * Design decisions:
 *   1. List of files: `git status --porcelain=v1 -z --untracked-files=all`, not `git diff --name-only`. git diff
 *      doesn't list untracked files at all and `git status` without --untracked-files=all shows only the directory
 *      of new files - here every single file is listed.
 *   2. "Diff" is not output of `git diff` (it skips untracked files, binary files, sometimes whole new files).
 *      Both full texts are returned instead and the browser compares them (MonacoDiff):
 *        staged:   original = HEAD:file,  modified = index (:file)
 *        unstaged: original = index (:file) (HEAD when not in index), modified = the file on disk
 *      A side which doesn't exist (new / deleted file) is "".
 *   3. Only whole files: stage = `git add -A -- files` (deletions too), unstage = `git reset -q -- files`
 *      (`git rm --cached` in a repository without any commit yet).
 *   4. Safety: every file of a request has to be one of the files of the current `git status` - nothing else of the
 *      repository can be touched or read through these endpoints. Git runs with execFile (no shell) and `--`.
 *   5. Pull = fast forward, or a merge commit when both sides have new commits (never a rebase: local commits are not
 *      rewritten). There is no UI to resolve conflicts, so a merge with conflicts is aborted: the repository stays
 *      as it was before and the error names the conflicting files.
 *   6. Push is never forced. push.default=simple: only the current branch, only to the branch of the same name.
 *      Branch without upstream: `push -u origin <branch>`.
 *   7. Commands which use the network can't ask for a password (GIT_TERMINAL_PROMPT=0) and are killed after
 *      NETWORK_TIMEOUT_MS.
 *
 * Details: ../ENDPOINTS.md "Git of AGENTS_MD_STORAGE"
 */
import fs from "node:fs";

import path from "node:path";

import { execFile } from "node:child_process";

import express from "express";

import type { Request, Response } from "express";

import { getMatcherDir } from "../lib/projectFile.ts";

import { HttpError, isInside, sendError } from "../lib/snippetFile.ts";

// bigger text is not sent to the browser (diff of it would be useless anyway)
const MAX_BYTES = 2 * 1024 * 1024;

// fetch, pull, push: remote which doesn't answer (or ssh waiting for a passphrase) must not hang the request
const NETWORK_TIMEOUT_MS = 60 * 1000;

// max number of commits returned by /git/history
const HISTORY_LIMIT = 200;

export type GitFile = {
  // path relative to the root of the repository
  file: string;
  // previous path of a renamed / copied file, otherwise null
  orig: string | null;
  // X and Y of `git status --porcelain`: index and worktree status
  index: string;
  worktree: string;
  staged: boolean;
  unstaged: boolean;
  untracked: boolean;
};

function git(
  cwd: string,
  args: string[],
  { buffer = false } = {}
): Promise<{ stdout: string | Buffer; code: number; stderr: string }> {
  return new Promise((resolve) => {
    execFile(
      "git",
      ["-c", "core.quotepath=off", ...args],
      { cwd, maxBuffer: 64 * 1024 * 1024, encoding: buffer ? "buffer" : "utf8" },
      (error, stdout, stderr) => {
        resolve({ stdout, code: error ? Number((error as any).code ?? 1) || 1 : 0, stderr: String(stderr) });
      }
    );
  });
}

async function gitOk(cwd: string, args: string[]): Promise<string> {
  const { stdout, code, stderr } = await git(cwd, args);

  if (code !== 0) {
    throw new HttpError(500, `git ${args.join(" ")} failed (${code}): ${stderr.trim() || String(stdout).trim()}`);
  }

  return String(stdout);
}

// root of the repository which holds AGENTS_MD_STORAGE (the directory itself might be a subdirectory of it)
async function repoDir(): Promise<string> {
  const storage = getMatcherDir();

  const { stdout, code, stderr } = await git(storage, ["rev-parse", "--show-toplevel"]);

  if (code !== 0) {
    throw new HttpError(500, `AGENTS_MD_STORAGE (${storage}) is not inside of a git repository: ${stderr.trim()}`);
  }

  return String(stdout).trim();
}

/**
 * Git command which uses the network (design decision 7). Everything it printed: git push reports on stderr.
 * Doesn't throw when git fails, the caller decides.
 */
async function gitNetwork(cwd: string, args: string[]): Promise<{ code: number; output: string }> {
  return new Promise((resolve) => {
    execFile(
      "git",
      ["-c", "core.quotepath=off", ...args],
      {
        cwd,
        maxBuffer: 64 * 1024 * 1024,
        encoding: "utf8",
        timeout: NETWORK_TIMEOUT_MS,
        env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
      },
      (error, stdout, stderr) => {
        const output = [stdout.trim(), stderr.trim()].filter(Boolean);

        if (error?.killed) {
          output.push(`killed: no answer in ${NETWORK_TIMEOUT_MS / 1000} seconds`);
        }

        resolve({ code: error ? Number(error.code) || 1 : 0, output: output.join("\n") });
      }
    );
  });
}

// output of a git command which is allowed to fail: null then
async function gitOrNull(dir: string, args: string[]): Promise<string | null> {
  const { stdout, code } = await git(dir, args);

  return code === 0 ? String(stdout).trim() : null;
}

// where the current branch is and where its upstream is (as of the last contact with the remote)
async function readSync(dir: string) {
  const [head, upstream, upstream_head, counts] = await Promise.all([
    gitOrNull(dir, ["rev-parse", "--verify", "-q", "HEAD"]),
    gitOrNull(dir, ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]),
    gitOrNull(dir, ["rev-parse", "--verify", "-q", "@{u}"]),
    gitOrNull(dir, ["rev-list", "--left-right", "--count", "HEAD...@{u}"]),
  ]);

  const [ahead, behind] = (counts ?? "0 0").split(/\s+/).map(Number);

  return { head, upstream, upstream_head, ahead, behind };
}

async function readStatus(dir: string) {
  const out = await gitOk(dir, ["status", "--porcelain=v1", "-z", "--untracked-files=all"]);

  const parts = out.split("\0");

  const files: GitFile[] = [];

  for (let i = 0; i < parts.length; i += 1) {
    const entry = parts[i];

    if (entry.length < 4) {
      continue;
    }

    const index = entry[0];

    const worktree = entry[1];

    const file = entry.slice(3);

    let orig: string | null = null;

    // rename / copy: the next element is the old path
    if (index === "R" || index === "C") {
      orig = parts[i + 1] ?? null;
      i += 1;
    }

    const untracked = index === "?";

    files.push({
      file,
      orig,
      index,
      worktree,
      untracked,
      staged: !untracked && index !== " " && index !== "!",
      unstaged: untracked || (worktree !== " " && worktree !== "!"),
    });
  }

  files.sort((a, b) => a.file.localeCompare(b.file));

  const { stdout: branch } = await git(dir, ["rev-parse", "--abbrev-ref", "HEAD"]);

  return { dir, branch: String(branch).trim(), ...(await readSync(dir)), files };
}

// files of the request: array of strings, each one of the current `git status`
function pickFiles(body: any, known: GitFile[]): string[] {
  const files = body?.files;

  if (!Array.isArray(files) || files.length === 0 || files.some((f) => typeof f !== "string")) {
    throw new HttpError(400, `"files" has to be a non empty array of strings`);
  }

  const allowed = new Set<string>();

  for (const f of known) {
    allowed.add(f.file);

    if (f.orig) {
      allowed.add(f.orig);
    }
  }

  const wrong = files.filter((f: string) => !allowed.has(f));

  if (wrong.length > 0) {
    throw new HttpError(400, `not changed files (not in git status): ${wrong.join(", ")}`);
  }

  return files;
}

function toText(buf: Buffer, what: string): { text: string; binary: boolean } {
  if (buf.length > MAX_BYTES) {
    return { text: `(${what}: ${buf.length} bytes - too big to show)`, binary: true };
  }

  if (buf.includes(0)) {
    return { text: `(${what}: binary file, ${buf.length} bytes)`, binary: true };
  }

  return { text: buf.toString("utf8"), binary: false };
}

// content of "<rev>:file" ("" when it doesn't exist there)
async function show(dir: string, rev: string, file: string): Promise<Buffer | null> {
  const { stdout, code } = await git(dir, ["show", `${rev}:${file}`], { buffer: true });

  return code === 0 ? (stdout as Buffer) : null;
}

async function status(req: Request, res: Response) {
  try {
    res.set("Cache-Control", "no-store").json(await readStatus(await repoDir()));
  } catch (e) {
    sendError(res, e);
  }
}

async function diff(req: Request, res: Response) {
  try {
    const dir = await repoDir();

    const { files } = await readStatus(dir);

    const file = String(req.query.file ?? "");

    const side = String(req.query.side ?? "");

    if (side !== "staged" && side !== "unstaged") {
      throw new HttpError(400, `"side" has to be "staged" or "unstaged"`);
    }

    const entry = files.find((f) => f.file === file);

    if (!entry) {
      throw new HttpError(404, `not changed file (not in git status): ${file}`);
    }

    let original: Buffer | null;

    let modified: Buffer | null;

    if (side === "staged") {
      // renamed: compare with the old path in HEAD
      original = await show(dir, "HEAD", entry.orig ?? file);
      modified = await show(dir, "", file);
    } else {
      original = entry.untracked ? null : (await show(dir, "", file)) ?? (await show(dir, "HEAD", file));

      const abs = path.join(dir, file);

      modified = fs.existsSync(abs) && fs.statSync(abs).isFile() ? fs.readFileSync(abs) : null;
    }

    const o = toText(original ?? Buffer.alloc(0), "original");

    const m = toText(modified ?? Buffer.alloc(0), "modified");

    res.set("Cache-Control", "no-store").json({
      file,
      side,
      original: o.text,
      modified: m.text,
      original_exists: original !== null,
      modified_exists: modified !== null,
      binary: o.binary || m.binary,
    });
  } catch (e) {
    sendError(res, e);
  }
}

async function stage(req: Request, res: Response) {
  try {
    const dir = await repoDir();

    const files = pickFiles(req.body, (await readStatus(dir)).files);

    await gitOk(dir, ["add", "-A", "--", ...files]);

    res.json(await readStatus(dir));
  } catch (e) {
    sendError(res, e);
  }
}

async function unstage(req: Request, res: Response) {
  try {
    const dir = await repoDir();

    const files = pickFiles(req.body, (await readStatus(dir)).files);

    const { code } = await git(dir, ["rev-parse", "--verify", "-q", "HEAD"]);

    if (code === 0) {
      await gitOk(dir, ["reset", "-q", "--", ...files]);
    } else {
      // no commit yet: nothing to reset to
      await gitOk(dir, ["rm", "-q", "-r", "--cached", "--", ...files]);
    }

    res.json(await readStatus(dir));
  } catch (e) {
    sendError(res, e);
  }
}

async function commit(req: Request, res: Response) {
  try {
    const dir = await repoDir();

    const message = req.body?.message;

    if (typeof message !== "string" || message.trim() === "") {
      throw new HttpError(400, `"message" has to be a non empty string`);
    }

    const output = await gitOk(dir, ["commit", "-m", message]);

    res.json({ output, ...(await readStatus(dir)) });
  } catch (e) {
    sendError(res, e);
  }
}

// "path" exists in HEAD
async function inHead(dir: string, file: string): Promise<boolean> {
  const { code } = await git(dir, ["cat-file", "-e", `HEAD:${file}`]);

  return code === 0;
}

function removeFromDisk(dir: string, file: string) {
  const abs = path.join(dir, file);

  if (!isInside(dir, abs)) {
    throw new HttpError(400, `file outside of the repository: ${file}`);
  }

  if (fs.existsSync(abs)) {
    fs.rmSync(abs, { force: true });
  }
}

async function discard(req: Request, res: Response) {
  try {
    const dir = await repoDir();

    const known = (await readStatus(dir)).files;

    const files = pickFiles(req.body, known);

    const side = req.body?.side;

    if (side !== "staged" && side !== "unstaged") {
      throw new HttpError(400, `"side" has to be "staged" or "unstaged"`);
    }

    for (const file of files) {
      const entry = known.find((f) => f.file === file || f.orig === file);

      if (!entry) {
        continue;
      }

      if (side === "unstaged") {
        if (entry.untracked) {
          removeFromDisk(dir, entry.file);
        } else {
          await gitOk(dir, ["restore", "--worktree", "--", entry.file]);
        }

        continue;
      }

      // staged: back to HEAD (old path of a rename too), files not in HEAD are removed
      for (const p of entry.orig ? [entry.orig, entry.file] : [entry.file]) {
        if (await inHead(dir, p)) {
          await gitOk(dir, ["restore", "--source=HEAD", "--staged", "--worktree", "--", p]);
        } else {
          await gitOk(dir, ["rm", "-q", "-f", "--cached", "--ignore-unmatch", "--", p]);

          removeFromDisk(dir, p);
        }
      }
    }

    res.json(await readStatus(dir));
  } catch (e) {
    sendError(res, e);
  }
}

async function history(req: Request, res: Response) {
  try {
    const dir = await repoDir();

    const { head, upstream_head } = await readSync(dir);

    const revs = [head, upstream_head].filter((rev) => rev !== null);

    if (revs.length === 0) {
      // no commit yet
      res.set("Cache-Control", "no-store").json({ commits: [], limit: HISTORY_LIMIT });

      return;
    }

    const both = head !== null && upstream_head !== null;

    // hashes only on one side
    const only = async (from: string, to: string) =>
      new Set(both ? (await gitOk(dir, ["rev-list", `${from}..${to}`])).split("\n").filter(Boolean) : []);

    const local = await only(upstream_head!, head!);

    const remote = await only(head!, upstream_head!);

    // fields separated with \x1f, commits with \0
    const out = await gitOk(dir, [
      "-c",
      "log.showSignature=false",
      "log",
      "-z",
      "--topo-order",
      `--max-count=${HISTORY_LIMIT}`,
      "--format=%H%x1f%h%x1f%an%x1f%aI%x1f%s",
      ...revs,
      "--",
    ]);

    const commits = out
      .split("\0")
      .filter(Boolean)
      .map((entry) => {
        const [hash, short, author, date, subject] = entry.split("\x1f");

        // without upstream nothing is on the remote
        const where = upstream_head === null || local.has(hash) ? "local" : remote.has(hash) ? "remote" : "both";

        return { hash, short, author, date, subject, where };
      });

    res.set("Cache-Control", "no-store").json({ commits, limit: HISTORY_LIMIT });
  } catch (e) {
    sendError(res, e);
  }
}

async function fetchRemote(req: Request, res: Response) {
  try {
    const dir = await repoDir();

    const { upstream } = await readSync(dir);

    if (upstream !== null) {
      const { code, output } = await gitNetwork(dir, ["fetch"]);

      if (code !== 0) {
        throw new HttpError(500, `git fetch failed (${code}): ${output}`);
      }
    }

    res.json(await readStatus(dir));
  } catch (e) {
    sendError(res, e);
  }
}

const mergeInProgress = async (dir: string) =>
  (await gitOrNull(dir, ["rev-parse", "--verify", "-q", "MERGE_HEAD"])) !== null;

async function pull(req: Request, res: Response) {
  try {
    const dir = await repoDir();

    const { branch, upstream } = await readStatus(dir);

    if (upstream === null) {
      throw new HttpError(409, `branch ${branch} has no upstream, nothing to pull from`);
    }

    // not started here: must not be aborted below
    if (await mergeInProgress(dir)) {
      throw new HttpError(409, "a merge is already in progress in this repository, finish it in a terminal first");
    }

    const { code, output } = await gitNetwork(dir, ["pull", "--no-rebase", "--ff", "--no-edit"]);

    if (code !== 0) {
      if (await mergeInProgress(dir)) {
        await gitOk(dir, ["merge", "--abort"]);

        throw new HttpError(
          409,
          `pull aborted, nothing has changed - merge it in a terminal (git pull --no-rebase):\n${output}`
        );
      }

      throw new HttpError(500, `git pull failed (${code}): ${output}`);
    }

    res.json({ output, ...(await readStatus(dir)) });
  } catch (e) {
    sendError(res, e);
  }
}

async function push(req: Request, res: Response) {
  try {
    const dir = await repoDir();

    const { upstream } = await readSync(dir);

    const branch = await gitOrNull(dir, ["symbolic-ref", "-q", "--short", "HEAD"]);

    if (branch === null) {
      throw new HttpError(409, "detached HEAD: no current branch to push");
    }

    const { code, output } = await gitNetwork(
      dir,
      upstream === null ? ["push", "-u", "origin", branch] : ["-c", "push.default=simple", "push"]
    );

    if (code !== 0) {
      throw new HttpError(500, `git push failed (${code}): ${output}`);
    }

    res.json({ output, ...(await readStatus(dir)) });
  } catch (e) {
    sendError(res, e);
  }
}

const router = express.Router({ caseSensitive: true, strict: true });

router.get("/git/status", status);
router.get("/git/diff", diff);
router.post("/git/stage", stage);
router.post("/git/unstage", unstage);
router.post("/git/commit", commit);
router.post("/git/discard", discard);
router.get("/git/history", history);
router.post("/git/fetch", fetchRemote);
router.post("/git/pull", pull);
router.post("/git/push", push);

export default router;
