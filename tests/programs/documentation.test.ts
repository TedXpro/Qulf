import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { understand } from "../../src/compiler.ts";
import { runProgram } from "../support/run-program.ts";

/** What the short examples in the document leave out. */
const BEFORE = `name = "Sara"
age = 21
names = ["Sara", "Abebe"]
things = [7, "coffee", 2.5, true]
x = 3
total = 0
fn make_tea():
    pause(3)
    return "tea"
fn make_toast():
    pause(2)
    return "toast"
`;

const document = readFileSync(new URL("../../docs/LANGUAGE.md", import.meta.url), "utf8").replaceAll("\r\n", "\n");
const examples = [...document.matchAll(/^```python\n(.*?)^```/gms)].map(([, code]) => code!);

test("the language description has examples", () => assert.ok(examples.length > 10));

for (const example of examples) {
  const [firstLine = ""] = example.split("\n");
  test(`the documented example "${firstLine}" does what it says`, async () => {
    const mistakes = example.split("\n").flatMap((line, index) => (line.includes("# error") ? [index + 1] : []));
    const { source, checked, diagnostics } = understand("test.qulf", BEFORE + example);
    if (mistakes.length > 0) {
      assert.equal(checked, undefined);
      const before = BEFORE.split("\n").length - 1;
      assert.deepEqual(diagnostics.map(({ span }) => source.lineAt(span.start) - before), mistakes);
      return;
    }

    const { exitCode, output, milliseconds } = await runProgram(BEFORE + example, { input: "20\n" });
    assert.equal(exitCode, 0);
    // A comment after print says what it shows: "Sara (22)", or "Sara: why".
    for (const [, shown] of example.matchAll(/print\(.*\) +# (.*?)(?:: .*)?$/gm)) {
      if (!shown!.startsWith("after")) assert.ok(output.includes(`${shown}\n`), `${shown} is missing in ${output}`);
    }
    if (example.includes("after 3 seconds")) assert.equal(milliseconds, 3000);
  });
}
