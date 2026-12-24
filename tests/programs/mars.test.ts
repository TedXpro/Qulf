import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { compile, understand } from "../../src/compiler.ts";
import { PROGRAMS } from "../support/damage.ts";
import { randomTwin } from "../support/random-program.ts";
import { runProgram, runtime } from "../support/run-program.ts";

/** Where MARS is, for example QULF_MARS=C:/Tools/Mars4_5.jar. It needs Java. */
const jar = process.env["QULF_MARS"];

const INPUT = "3\n4\nseven\n7\n10\n";
const FAILING = ["x = 0\nprint(1)\nprint(1 / x)", "x = 2147483647\nx += 1\nprint(x)", "fn f(n):\n    return f(n + 1) + 1\nprint(f(1))"];
const programs = [...PROGRAMS, ...FAILING, ...Array.from({ length: Number(process.env["QULF_MARS_RANDOM"] ?? 12) }, (_, seed) => randomTwin(seed).qulf)];

const folder = mkdtempSync(join(tmpdir(), "qulf-mars-"));
after(() => rmSync(folder, { recursive: true }));

interface Outcome {
  readonly output: string;
  readonly mistakes: string;
  readonly exitCode: number;
}

function runInMars(assembly: string, name: string): Promise<Outcome> {
  const path = join(folder, name);
  writeFileSync(path, assembly);
  return new Promise((resolve) => {
    const child = execFile("java", ["-jar", jar!, "nc", path], { encoding: "utf8", maxBuffer: 1 << 26 }, (error, output, mistakes) => {
      const exitCode = typeof error?.code === "number" ? error.code : 0;
      // MARS ends the output with an empty line. Java may mention its own settings.
      resolve({ output: output.replace(/\r?\n$/, ""), mistakes: mistakes.replace(/^Picked up .*\r?\n/gm, ""), exitCode });
    });
    child.stdin!.on("error", () => {}); // a program can end before it read everything
    child.stdin!.end(INPUT);
  });
}

test("programs do the same in MARS as in our simulator", { skip: !jar && "QULF_MARS is not set" }, async () => {
  const waiting = [...programs.entries()];
  const work = async () => {
    for (let next = waiting.shift(); next; next = waiting.shift()) {
      const [index, program] = next;
      const { assembly } = compile(understand("test.qulf", program), runtime);
      // MARS gives programs 4 MB for their objects.
      const { output, mistakes, exitCode } = await runProgram(program, { input: INPUT, memory: 3 << 20 });
      assert.deepEqual(await runInMars(assembly, `${index}.asm`), { output, mistakes, exitCode }, program);
    }
  };
  await Promise.all(Array.from({ length: 8 }, work));
});
