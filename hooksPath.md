# gitz and `core.hooksPath`

In short: **gitz doesn't need `core.hooksPath` and never sets it.** gitz needs its hooks to be
in the directory git runs hooks from, and `core.hooksPath` is the git setting which can move
that directory. So gitz has to respect it.

## What gitz does

gitz keeps chosen files (e.g. `.env`) encrypted in git and plain in your working directory.

- `gitz.sh` is the list of these files. It is committed, so every clone uses the same list.
- The key is an ssh key loaded in the ssh-agent. `GITZ_SSH_KEY` says which one.
- `gitz init` connects a clone with gitz. It is run once in every clone.

After that you use plain git: `git add` encrypts, checkout and `git pull` decrypt.

## How it works: the lock and the guard

`gitz init` sets up two separate things inside `.git`:

|                             | Filter (the lock)                            | Hooks (the guard)                          |
| --------------------------- | -------------------------------------------- | ------------------------------------------ |
| What it does                | encrypts and decrypts the listed files       | checks that no listed file is stored plain |
| When git calls it           | when a file goes into git or comes out of it | around commit, push, checkout and pull     |
| Where it is set up          | `.git/config` and `.git/info/attributes`     | the hooks directory                        |
| Depends on `core.hooksPath` | **no**                                       | **yes**                                    |

The four hooks:

| Hook                          | What it does                                                      |
| ----------------------------- | ----------------------------------------------------------------- |
| `pre-commit`                  | stops a commit with a listed file stored plain                    |
| `pre-push`                    | stops a push with a listed file stored plain in any pushed commit |
| `post-checkout`, `post-merge` | refresh the attributes, say what was decrypted                    |

Why a guard, when the filter already encrypts? A plain version can still get into git, for
example when a file was staged before it was put on the list. The hooks look at what is really
stored.

## What `core.hooksPath` is

By default git runs hooks from `.git/hooks`. When `core.hooksPath` is set, git runs them
**only** from the directory named there and ignores `.git/hooks`. Tools like husky use it.

```sh
git config --show-origin --get core.hooksPath   # is it set, and where (prints nothing: not set)
git rev-parse --git-path hooks                  # the directory git really uses
```

## How gitz uses it

- **`gitz init`** asks git for the hooks directory (the second command above) and installs its
  hooks there. A hook of the same name which is already there is kept as `<name>.pre-gitz` and
  called first.
- **`gitz status`** looks for the hooks in the same directory:
  - `ok   hooks: ...` or `FAIL hooks: missing ...` says whether they are there
  - `warn core.hooksPath is set to ...` says that git doesn't use `.git/hooks`. It is only
    information: it doesn't change the exit code

## What can go wrong

In all these cases the filter still encrypts. What can be lost is the guard, and **git says
nothing about missing hooks**. `gitz status` does.

| Situation                                                            | What happens                                                                                                                            | What to do                                                                                          |
| -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| not set                                                              | hooks are in `.git/hooks`                                                                                                               | nothing                                                                                             |
| set before `gitz init`                                               | hooks are installed in that directory                                                                                                   | nothing                                                                                             |
| set or changed after `gitz init`                                     | git looks in the new directory, the hooks are in the old one                                                                            | `gitz init` again                                                                                   |
| the directory doesn't exist                                          | git runs no hooks                                                                                                                       | is the path right? Yes: `gitz init` creates it. No: correct the path, then `gitz init`              |
| absolute path, the repository was moved                              | the path still points to the old place: git runs no hooks                                                                               | correct the path **first**, then `gitz init`. Otherwise `gitz init` creates the old directory again |
| a directory shared by many repositories (e.g. set in `~/.gitconfig`) | the hooks of gitz run in all of them. They do nothing where no file is listed, but without gitz in PATH they stop every commit and push | better a separate directory for the repository                                                      |

## Absolute or relative

```sh
git config core.hooksPath .git/.sshhooks    # relative: still right after the repository is moved
git config --unset core.hooksPath           # back to .git/hooks, then run: gitz init
```

Before `--unset`, check what else is in that directory: the hooks of other tools stop running too.

A relative path has one weak point: in a linked worktree (`git worktree add`) `.git` is a file,
not a directory, so `.git/.sshhooks` is not found there. When `core.hooksPath` is not set at
all, worktrees work too: git uses the hooks of the main repository.

Claude Code changes a relative `core.hooksPath` to an absolute one when it creates a worktree
(`claude --worktree`, seen in version 2.1.348), and it stays like that in `.git/config`. If you
find an absolute path which you didn't set, this is a likely reason.
