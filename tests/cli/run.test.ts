import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { run } from "../../src/cli/run.ts";

const folder = mkdtempSync(join(tmpdir(), "qulf-"));
after(() => rmSync(folder, { recursive: true }));

function runOn(program: string) {
  const path = join(folder, "test.qulf");
  writeFileSync(path, program);
  return run(["tokens", path]);
}

test("qulf tokens shows a table of tokens", () => {
  assert.deepEqual(runOn('print("Hi {name}")\n'), {
    exitCode: 0,
    output: `line  token       written as
   1  NAME        print
   1  (           (
   1  TEXT        "Hi {name}"
        | "Hi "
   1    | NAME        name
   1  )           )
   1  NEWLINE
   2  EOF`,
  });
});

test("mistakes are explained in the language of the program", () => {
  const english = runOn("for i in 1 to 3;");
  assert.equal(english.exitCode, 1);
  assert.match(english.output, /^test\.qulf, line 1\n[^]*Start a new line instead\.$/);

  const amharic = runOn("ለእያንዳንዱ ሀ ውስጥ 1 እስከ 3;");
  assert.equal(amharic.exitCode, 1);
  assert.match(amharic.output, /^test\.qulf፣ መስመር 1\n[^]*አዲስ መስመር ይጀምሩ።$/);
});

test("wrong use of the command is explained", () => {
  for (const args of [[], ["tokens"], ["unknown", "a.qulf"], ["tokens", "a", "b"]]) {
    const { exitCode, output } = run(args);
    assert.equal(exitCode, 2);
    assert.match(output, /^Usage: /);
  }
  assert.deepEqual(run(["tokens", "missing.qulf"]), { exitCode: 2, output: "There is no such file: missing.qulf" });
});
