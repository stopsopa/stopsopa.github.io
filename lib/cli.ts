/**
 * Small wrapper around child_process.spawn.
 *
 * Runs a program with arguments (no shell involved - args are passed as-is),
 * lets caller listen to stdout and stderr separately while they flow,
 * and resolves promise once the process exits and its streams are closed.
 *
 * Steps:
 *  1. spawn program with args, env = process.env merged with options.env
 *  2. forward every stdout/stderr chunk to options.onStdout / options.onStderr
 *  3. also collect whole stdout/stderr into strings
 *  4. resolve { code, signal, stdout, stderr } on 'close' (non-zero code does NOT reject)
 *  5. reject only when process could not be started (e.g. ENOENT - program not found)
 *
 * Pipes of the shell without the shell:
 *  - options.stdin: string written to stdin of the program (what "something | program" does)
 *  - sub(content) as an argument: equivalent of bash process substitution "program <(something)".
 *    The content is written to a temporary file (private directory in os.tmpdir(), removed when the program ends)
 *    and the argument is replaced with the path to that file - the program just reads a file, like with <().
 *    Why a file and not a pipe like bash does (/dev/fd/63): node gives the child sockets, not pipes,
 *    and on Linux a socket can't be opened through /dev/fd/N (ENXIO).
 *
 * Examples:
 *
 *   import { cli } from "./cli.ts";
 *
 *   // simple - just wait for result
 *   const { code, stdout } = await cli("ls", ["-la", "/tmp"]);
 *
 *   // stream output live as it flows
 *   await cli("bash", ["-c", "echo out; echo err >&2"], {
 *     onStdout: (chunk) => process.stdout.write(chunk),
 *     onStderr: (chunk) => process.stderr.write(chunk),
 *   });
 *
 *   // inject env vars (merged on top of process.env)
 *   await cli("node", ["script.js"], { env: { NODE_ENV: "production" } });
 *
 *   // remove inherited env var from child (undefined value = not passed)
 *   await cli("node", ["script.js"], { env: { NODE_OPTIONS: undefined } });
 *
 *   // run with ONLY given env vars (process.env not inherited)
 *   await cli("node", ["script.js"], { env: { PATH: "/usr/bin" }, inheritEnv: false });
 *
 *   // run in different directory (working directory of the child process)
 *   await cli("git", ["status"], { pwd: "/some/repo" });
 *
 *   // stdin:  echo "abc" | tr a-z A-Z
 *   const { stdout } = await cli("tr", ["a-z", "A-Z"], { stdin: "abc" });
 *
 *   // pipe of two programs:  find snippets -name '*.md' | matcher AGENTS.md
 *   const list = await cli("find", ["snippets", "-name", "*.md"]);
 *   const result = await cli("matcher", ["AGENTS.md"], { stdin: list.stdout });
 *
 *   // process substitution:  matcher --search <(echo '{"tags":["css"]}')
 *   import { cli, sub } from "./cli.ts";
 *   await cli("matcher", ["--search", sub(JSON.stringify({ tags: ["css"] }))], { stdin: list.stdout });
 *
 *   // more than one:  diff <(echo a) <(echo b)
 *   await cli("diff", [sub("a\n"), sub("b\n")]);
 *
 *   // everything together
 *   const { code } = await cli("bash", ["deploy.sh"], {
 *     pwd: "/some/repo",
 *     env: { STAGE: "prod" },
 *     onStdout: (chunk) => process.stdout.write(chunk),
 *   });
 */

import { spawn, type StdioOptions } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// argument of the program created with sub(): replaced by cli() with a path to a temporary file with the content
export type Substitution = {
  content: string;
};

/**
 * Equivalent of bash process substitution <(...) for cli():
 *
 *   bash:  program --config <(echo "content")
 *   node:  cli("program", ["--config", sub("content\n")])
 */
export function sub(content: string): Substitution {
  return { content };
}

export type CliOptions = {
  // extra env vars, merged on top of process.env (unless inheritEnv: false)
  env?: Record<string, string | undefined>;
  // default true - set false to pass ONLY options.env to the child
  inheritEnv?: boolean;
  // working directory for the child process (default: current process.cwd())
  pwd?: string;
  // written to stdin of the child, then stdin is closed. Not given: stdin is not connected at all ("ignore")
  stdin?: string;
  // called with every stdout chunk as it arrives
  onStdout?: (chunk: string) => void;
  // called with every stderr chunk as it arrives
  onStderr?: (chunk: string) => void;
};

export type CliResult = {
  // exit code, null if process was killed by signal
  code: number | null;
  // signal which killed the process, null if exited normally
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
};

export function cli(
  program: string,
  args: (string | Substitution)[] = [],
  options: CliOptions = {}
): Promise<CliResult> {
  const { env = {}, inheritEnv = true, pwd, stdin, onStdout, onStderr } = options;

  return new Promise((resolve, reject) => {
    // directory with files of sub() arguments, created only when there is at least one
    let tmpDir: string | undefined;

    const cleanup = () => {
      if (tmpDir) {
        fs.rmSync(tmpDir, { recursive: true, force: true });

        tmpDir = undefined;
      }
    };

    try {
      // sub(content) -> path to a temporary file with that content
      const finalArgs = args.map((arg, index) => {
        if (typeof arg === "string") {
          return arg;
        }

        // mkdtemp: directory with random name, accessible only for the current user
        tmpDir ??= fs.mkdtempSync(path.join(os.tmpdir(), "cli-sub-"));

        const file = path.join(tmpDir, String(index));

        fs.writeFileSync(file, arg.content);

        return file;
      });

      const stdio: StdioOptions = [stdin === undefined ? "ignore" : "pipe", "pipe", "pipe"];

      const child = spawn(program, finalArgs, {
        cwd: pwd,
        env: inheritEnv ? { ...process.env, ...env } : env,
        stdio,
      });

      let stdout = "";
      let stderr = "";

      child.stdout!.setEncoding("utf8");
      child.stderr!.setEncoding("utf8");

      child.stdout!.on("data", (chunk: string) => {
        stdout += chunk;
        onStdout?.(chunk);
      });

      child.stderr!.on("data", (chunk: string) => {
        stderr += chunk;
        onStderr?.(chunk);
      });

      if (child.stdin) {
        // program which exits (or closes stdin) without reading everything gives EPIPE here - that is its right,
        // the result is still its exit code. Without the listener it would crash the whole node process.
        child.stdin.on("error", () => {});

        child.stdin.end(stdin);
      }

      // 'error' fires when process couldn't be spawned (or killed failed)
      child.on("error", (e) => {
        cleanup();

        reject(e);
      });

      // 'close' (not 'exit') - guarantees stdout/stderr were fully flushed
      child.on("close", (code, signal) => {
        cleanup();

        resolve({ code, signal, stdout, stderr });
      });
    } catch (e) {
      cleanup();

      reject(e);
    }
  });
}
