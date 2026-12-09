/**
 * Tests for lib/cli.ts using native node test runner.
 *
 * Uses process.execPath (current node binary) as the spawned program
 * so tests don't depend on any external tools.
 *
 * Fixture programs in lib/cli.fixtures/ (emit.sh - bash, emit.ts - node with native type stripping)
 * simulate a real slow program: delayed stdout/stderr, env var, pwd and exit code.
 *
 * Run:
 *   node --test lib/cli.test.ts
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cli, sub, type CliOptions } from "./cli.ts";

const node = process.execPath;

const fixturesDir = join(import.meta.dirname, "cli.fixtures");

/**
 * Strip debugger-related vars (e.g. VS Code auto attach) so child node processes
 * don't print "Debugger listening..." into stderr and don't slow down startup.
 * undefined value = var removed from child env.
 */
const noDebug: CliOptions["env"] = {
  NODE_OPTIONS: undefined,
  VSCODE_INSPECTOR_OPTIONS: undefined,
};

test("collects stdout and resolves with exit code 0", async () => {
  const result = await cli(node, ["-e", "process.stdout.write('hello')"], { env: noDebug });

  assert.equal(result.code, 0);
  assert.equal(result.signal, null);
  assert.equal(result.stdout, "hello");
  assert.equal(result.stderr, "");
});

test("passes arguments as-is (no shell interpretation)", async () => {
  const result = await cli(node, ["-e", "console.log(JSON.stringify(process.argv.slice(1)))", "a b", "$HOME", "*"]);

  assert.deepEqual(JSON.parse(result.stdout), ["a b", "$HOME", "*"]);
});

test("streams stdout and stderr separately to callbacks", async () => {
  const outChunks: string[] = [];
  const errChunks: string[] = [];

  const result = await cli(node, ["-e", "process.stdout.write('out1'); process.stderr.write('err1');"], {
    env: noDebug,
    onStdout: (chunk) => outChunks.push(chunk),
    onStderr: (chunk) => errChunks.push(chunk),
  });

  assert.equal(outChunks.join(""), "out1");
  assert.equal(errChunks.join(""), "err1");
  assert.equal(result.stdout, "out1");
  assert.equal(result.stderr, "err1");
});

test("callbacks receive data before process exits", async () => {
  const events: string[] = [];
  let settled = false;
  let settledWhenFirstChunk: boolean | undefined;

  // print, wait, print again - first chunk must arrive while promise is still pending
  const script = "console.log('first'); setTimeout(() => console.log('second'), 300);";

  const promise = cli(node, ["-e", script], {
    env: noDebug,
    onStdout: (chunk) => {
      settledWhenFirstChunk ??= settled;
      events.push(chunk.trim());
    },
  }).finally(() => {
    settled = true;
  });

  await promise;

  assert.equal(settledWhenFirstChunk, false);
  assert.deepEqual(events, ["first", "second"]);
});

/**
 * Same scenario against both fixture programs (bash and node/ts):
 * slow stdout/stderr + injected env var + pwd + exit code, all captured in one call.
 */
const fixtures: { name: string; program: string; args: string[] }[] = [
  { name: "bash emit.sh", program: "bash", args: [join(fixturesDir, "emit.sh")] },
  { name: "node emit.ts", program: node, args: [join(fixturesDir, "emit.ts")] },
];

for (const fixture of fixtures) {
  test(`${fixture.name}: slow stdout/stderr streamed, env + pwd seen by child, exit code captured`, async () => {
    // realpath because on macOS tmpdir is a symlink (/var -> /private/var)
    const dir = realpathSync(tmpdir());
    const start = Date.now();

    const outChunks: { text: string; at: number }[] = [];
    const errChunks: string[] = [];

    let settled = false;
    let settledWhenFirstChunk: boolean | undefined;

    // 3 lines, 0.2s apart, exit code 5
    const result = await cli(fixture.program, [...fixture.args, "3", "0.2", "5"], {
      env: { ...noDebug, CLI_FIXTURE_VAR: "with spaces & $pecial" },
      pwd: dir,
      onStdout: (chunk) => {
        settledWhenFirstChunk ??= settled;
        outChunks.push({ text: chunk, at: Date.now() - start });
      },
      onStderr: (chunk) => errChunks.push(chunk),
    }).finally(() => {
      settled = true;
    });

    // output was streaming while process was still running
    assert.equal(settledWhenFirstChunk, false);

    // chunks spread in time (not all delivered at once at the end)
    const firstAt = outChunks.find((c) => c.text.includes("out1"))?.at ?? -1;
    const lastAt = outChunks.find((c) => c.text.includes("out3"))?.at ?? -1;
    assert.ok(lastAt - firstAt >= 300, `chunks not spread in time: ${JSON.stringify(outChunks)}`);

    // full stdout: lines + env var seen by child + its working directory
    assert.equal(result.stdout, `out1\nout2\nout3\nenv:with spaces & $pecial\npwd:${dir}\n`);
    assert.equal(outChunks.map((c) => c.text).join(""), result.stdout);

    // stderr kept separately
    assert.equal(result.stderr, "err1\nerr2\nerr3\n");
    assert.equal(errChunks.join(""), result.stderr);

    // exit code captured in the same call
    assert.equal(result.code, 5);
    assert.equal(result.signal, null);
  });

  test(`${fixture.name}: exit code 0 and default pwd`, async () => {
    const result = await cli(fixture.program, [...fixture.args, "1", "0", "0"], { env: noDebug });

    assert.equal(result.code, 0);
    assert.equal(result.stdout, `out1\nenv:\npwd:${realpathSync(process.cwd())}\n`);
    assert.equal(result.stderr, "err1\n");
  });
}

test("resolves (not rejects) on non-zero exit code", async () => {
  const result = await cli(node, ["-e", "console.error('boom'); process.exit(3)"], { env: noDebug });

  assert.equal(result.code, 3);
  assert.equal(result.stderr.trim(), "boom");
});

test("injects env vars merged with process.env", async () => {
  const result = await cli(
    node,
    ["-e", "console.log(process.env.CLI_TEST_VAR + '|' + (process.env.PATH ? 'has-path' : 'no-path'))"],
    {
      env: { CLI_TEST_VAR: "injected" },
    }
  );

  assert.equal(result.stdout.trim(), "injected|has-path");
});

test("inheritEnv: false passes only given env", async () => {
  const result = await cli(
    node,
    ["-e", "console.log(process.env.CLI_TEST_VAR + '|' + (process.env.PATH ? 'has-path' : 'no-path'))"],
    {
      env: { CLI_TEST_VAR: "only" },
      inheritEnv: false,
    }
  );

  assert.equal(result.stdout.trim(), "only|no-path");
});

test("reports signal when process is killed", async () => {
  const result = await cli(node, ["-e", "process.kill(process.pid, 'SIGTERM')"]);

  assert.equal(result.code, null);
  assert.equal(result.signal, "SIGTERM");
});

test("rejects when program does not exist", async () => {
  await assert.rejects(cli("/non/existing/program-xyz", []), { code: "ENOENT" });
});

/**
 * stdin option: what "something | program" does in the shell
 */
const echoStdin = "process.stdin.pipe(process.stdout)";

test("stdin: string is delivered to the program and stdin is closed", async () => {
  const result = await cli(node, ["-e", echoStdin], { env: noDebug, stdin: "line one\nline two\n" });

  assert.equal(result.code, 0);
  assert.equal(result.stdout, "line one\nline two\n");
});

test("stdin: empty string = empty, closed stdin (program doesn't hang)", async () => {
  const result = await cli(node, ["-e", echoStdin], { env: noDebug, stdin: "" });

  assert.equal(result.code, 0);
  assert.equal(result.stdout, "");
});

test("stdin: not given = not connected, program reading it gets end of input straight away", async () => {
  const result = await cli(node, ["-e", echoStdin], { env: noDebug });

  assert.equal(result.code, 0);
  assert.equal(result.stdout, "");
});

test("stdin: big input (bigger than pipe buffer) arrives complete", async () => {
  const big = "0123456789abcdef".repeat(64 * 1024); // 1MB

  const script = "let n = 0; process.stdin.on('data', (c) => (n += c.length)).on('end', () => console.log(n));";

  const result = await cli(node, ["-e", script], { env: noDebug, stdin: big });

  assert.equal(result.stdout.trim(), String(big.length));
});

test("stdin: program which exits without reading stdin doesn't break anything (EPIPE ignored)", async () => {
  const big = "x".repeat(4 * 1024 * 1024);

  const result = await cli(node, ["-e", "process.exit(4)"], { env: noDebug, stdin: big });

  assert.equal(result.code, 4);
});

test("pipe of two programs: stdout of the first is stdin of the second", async () => {
  // printf 'b\na\n' | sort
  const first = await cli("printf", ["b\\na\\n"]);

  const second = await cli("sort", [], { stdin: first.stdout });

  assert.equal(second.stdout, "a\nb\n");
});

/**
 * sub(): equivalent of bash process substitution, program <(something)
 */
const printFile = "process.stdout.write(require('fs').readFileSync(process.argv[1], 'utf8'))";

test("sub(): program reads the content from the path it got as an argument - cat <(printf 'hello')", async () => {
  const result = await cli("cat", [sub("hello")]);

  assert.equal(result.code, 0);
  assert.equal(result.stdout, "hello");
});

test("sub(): content is delivered byte for byte (json, quotes, new lines, unicode, no new line at the end)", async () => {
  const content = JSON.stringify({ description: 'it\'s "quoted" $HOME `x` \\ zażółć 🎉', tags: ["a", "b"] }, null, 2);

  const result = await cli(node, ["-e", printFile, sub(content)], { env: noDebug });

  assert.equal(result.stdout, content);
  assert.deepEqual(JSON.parse(result.stdout).tags, ["a", "b"]);
});

test("sub(): empty content is an empty file", async () => {
  const result = await cli("wc", ["-c", sub("")]);

  assert.equal(result.code, 0);
  assert.match(result.stdout, /^\s*0\s/);
});

test("sub(): more than one in the same call - diff <(printf 'a\\n') <(printf 'b\\n')", async () => {
  const same = await cli("diff", [sub("a\n"), sub("a\n")]);

  assert.equal(same.code, 0);

  const different = await cli("diff", [sub("a\n"), sub("b\n")]);

  assert.equal(different.code, 1);
  assert.match(different.stdout, /< a\n---\n> b/);
});

test("sub(): mixed with regular arguments, position is kept - program --flag <(...) last", async () => {
  // bash, not node: node would take "--flag" as its own option
  const script = 'echo "${1} $(cat "${2}") ${3}"';

  const result = await cli("bash", ["-c", script, "bash", "--flag", sub("content"), "last"]);

  assert.equal(result.stdout.trim(), "--flag content last");
});

test("sub() together with stdin - printf 'list' | program <(printf 'query')", async () => {
  const script =
    "let stdin = ''; process.stdin.on('data', (c) => (stdin += c)).on('end', () => " +
    "console.log(JSON.stringify({ stdin, file: require('fs').readFileSync(process.argv[1], 'utf8') })));";

  const result = await cli(node, ["-e", script, sub("query")], { env: noDebug, stdin: "list" });

  assert.deepEqual(JSON.parse(result.stdout), { stdin: "list", file: "query" });
});

test("sub(): big content (bigger than pipe buffer)", async () => {
  const big = "0123456789abcdef".repeat(64 * 1024); // 1MB

  const result = await cli("wc", ["-c", sub(big)]);

  assert.equal(parseInt(result.stdout, 10), big.length);
});

test("sub(): temporary file exists while the program runs and is removed after it ends", async () => {
  const script = "console.log(process.argv[1] + '|' + require('fs').existsSync(process.argv[1]))";

  const result = await cli(node, ["-e", script, sub("x")], { env: noDebug });

  const [file, existed] = result.stdout.trim().split("|");

  assert.equal(existed, "true");
  assert.equal(existsSync(file), false);
  // whole temporary directory is gone, not only the file
  assert.equal(existsSync(join(file, "..")), false);
});

test("sub(): temporary file is removed also when the program fails", async () => {
  const result = await cli(node, ["-e", "console.log(process.argv[1]); process.exit(2)", sub("x")], { env: noDebug });

  assert.equal(result.code, 2);
  assert.equal(existsSync(result.stdout.trim()), false);
});

test("sub(): program which can't be started still rejects (and doesn't leave the promise pending)", async () => {
  await assert.rejects(cli("/non/existing/program-xyz", [sub("x")], { stdin: "y" }), { code: "ENOENT" });
});

test("sub(): bash script sees it the same way as its own <(...)", async () => {
  // the same script once fed by bash process substitution, once by sub()
  const script = 'cat "${1}" | tr a-z A-Z';

  const viaBash = await cli("bash", ["-c", `f() { ${script}; }; f <(printf 'query')`]);

  const viaSub = await cli("bash", ["-c", script, "bash", sub("query")]);

  assert.equal(viaBash.stdout, "QUERY");
  assert.equal(viaSub.stdout, viaBash.stdout);
});
