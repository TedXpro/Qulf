import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, test } from "node:test";

import { run } from "../../src/cli/run.ts";

const folder = mkdtempSync(join(tmpdir(), "qulf-"));
after(() => rmSync(folder, { recursive: true }));

/** Runs a command, and collects what it writes. */
async function qulf(...args: string[]) {
  const written = { output: "", mistakes: "" };
  const exitCode = await run(args, {
    write: (stream, bytes) => void (written[stream] += new TextDecoder().decode(bytes)),
    read: () => Promise.resolve(undefined),
    now: () => 0,
    wait: () => Promise.resolve(),
  });
  return { exitCode, ...written };
}

function save(program: string): string {
  const path = join(folder, "test.qulf");
  writeFileSync(path, program);
  return path;
}

test("qulf tokens shows a table of tokens", async () => {
  assert.deepEqual(await qulf("tokens", save('print("Hi {name}")\n')), {
    exitCode: 0,
    output: `line  token       written as
   1  NAME        print
   1  (           (
   1  TEXT        "Hi {name}"
        | "Hi "
   1    | NAME        name
   1  )           )
   1  NEWLINE
   2  EOF
`,
    mistakes: "",
  });
});

test("every phase can be looked at", async () => {
  const path = save("print(1 + 2)\n");
  assert.match((await qulf("tree", path)).output, /^program\n└── call\n/);
  assert.equal((await qulf("check", path)).output, "No mistakes found.\n");
  assert.match((await qulf("ir", path)).output, /^main\(\):\n {4}# 1: print\(1 \+ 2\)\n {4}write_whole\(3\)\n/);
  assert.match((await qulf("asm", path)).output, /^# test\.qulf, compiled by Qulf\n[^]*\nmain:\n/);
  assert.deepEqual(await qulf("run", path), { exitCode: 0, output: "3\n", mistakes: "" });
});

test("assembly can be saved", async () => {
  const target = join(folder, "test.asm");
  assert.deepEqual(await qulf("asm", save("print(1)"), target), { exitCode: 0, output: "", mistakes: "" });
  assert.match(readFileSync(target, "utf8"), /\nmain:\n/);
});

test("a command only minds the mistakes of the phases it needs", async () => {
  const meaning = save('print("a" + 1)');
  assert.deepEqual(await Promise.all(["tokens", "tree", "check", "run"].map(async (name) => (await qulf(name, meaning)).exitCode)), [0, 0, 1, 1]);
  const grammar = save("print(1 +)");
  assert.deepEqual(await Promise.all(["tokens", "tree", "check"].map(async (name) => (await qulf(name, grammar)).exitCode)), [0, 1, 1]);
  assert.equal((await qulf("tokens", save("print(1;)"))).exitCode, 1);
});

test("mistakes are explained in the language of the program", async () => {
  const english = await qulf("tokens", save("for i in 1 to 3;"));
  assert.match(english.mistakes, /^test\.qulf, line 1\n[^]*Start a new line instead\.\n\n$/);
  const amharic = await qulf("check", save("ለእያንዳንዱ ሀ ውስጥ 1 እስከ 3;"));
  assert.match(amharic.mistakes, /^test\.qulf፣ መስመር 1\n[^]*አዲስ መስመር ይጀምሩ።\n\n$/);
  assert.equal((await qulf("check", save("አትም(1)"))).output, "ምንም ስህተት አልተገኘም።\n");
});

test("hints do not stop a program", async () => {
  const { exitCode, output, mistakes } = await qulf("run", save("x = 1\nprint(2)"));
  assert.deepEqual([exitCode, output], [0, "2\n"]);
  assert.match(mistakes, /^test\.qulf, line 1 \(hint\)\n[^]*x is given a value, but never used/);
});

test("wrong use of the command is explained", async () => {
  for (const args of [[], ["tokens"], ["unknown", "a.qulf"], ["toString", "a.qulf"], ["run", "a", "b"], ["asm", "a", "b", "c"]]) {
    const { exitCode, mistakes } = await qulf(...args);
    assert.equal(exitCode, 2);
    assert.match(mistakes, /^Usage: /);
  }
  assert.deepEqual(await qulf("run", "missing.qulf"), { exitCode: 2, output: "", mistakes: "There is no such file: missing.qulf\n" });
});

test("the real command talks to the real terminal", () => {
  const main = fileURLToPath(new URL("../../src/cli/main.ts", import.meta.url));
  const path = save('name = input("Name? ")\npause(0.1)\nprint("Hi {name}")\nprint(1 / len(input()))\n');
  const { status, stdout, stderr } = spawnSync(process.execPath, [...process.execArgv, main, "run", path], { input: "ሳራ\n\n", encoding: "utf8" });
  assert.deepEqual([status, stdout], [1, "Name? Hi ሳራ\n"]);
  assert.match(stderr, /divides by zero/);
});
