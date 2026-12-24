import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

import { randomTwin } from "../support/random-program.ts";
import { runProgram } from "../support/run-program.ts";

const COUNT = 200;
const hasPython = spawnSync("python", ["--version"]).status === 0;

/** What Qulf says for each reason the Python half can stop for. */
const REASONS: Record<string, RegExp> = {
  "too large": /^The result is too large/m,
  zero: /^This divides by zero/m,
  "no item": /^There is no item at this position/m,
  "no key": /^The dictionary does not have this key/m,
};

test("random programs do the same as in Python", { skip: !hasPython && "Python is not installed" }, async () => {
  const twins = Array.from({ length: COUNT }, (_, seed) => randomTwin(seed));
  const { stdout, stderr } = spawnSync("python", [fileURLToPath(new URL("../support/run-python.py", import.meta.url))], {
    input: JSON.stringify(twins.map(({ python }) => python)),
    encoding: "utf8",
    maxBuffer: 1 << 28,
  });
  assert.equal(stderr, "");
  const results = JSON.parse(stdout) as [output: string, reason: string][];

  for (const [index, [expected, reason]] of results.entries()) {
    if (reason === "too long") continue;
    for (const optimize of [true, false]) {
      const { qulf } = twins[index]!;
      const { output, mistakes } = await runProgram(qulf, { optimize });
      assert.equal(output, expected, `Program ${index}:\n${qulf}`);
      if (reason === "") assert.equal(mistakes, "");
      else assert.match(mistakes, REASONS[reason]!);
    }
  }
});
