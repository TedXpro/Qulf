import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

import { compile, understand } from "../../src/compiler.ts";
import { render } from "../../src/diagnostics/diagnostic.ts";
import { runProgram, runtime } from "../support/run-program.ts";

const folder = new URL("../../examples/", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, folder), "utf8");

const EXPECTED: Record<string, string> = {
  hello: "Hello Sara!\nWelcome to Qulf\nWelcome to Qulf\nWelcome to Qulf\n",
  even_sum:
    "How many values do you want to enter? 5 is the maximum amount allowed\n" +
    "How many values do you want to enter? Enter value 1: Enter value 2: That is not a number. Please try again.\n" +
    "Enter value 2: Enter value 3: The values are [4, 7, 10]\nThe sum of even values is 14\n",
  shopping: "Sorry, no tea today\nTotal: 4.75\n",
  students:
    "Sara (21) has an average of 87.75\n7 doubled is 14\ncoffee has 6 letters\n2.5 doubled is 5.0\ntrue\nSara (21)\n",
  breakfast: "Boiling water...\nToasting bread...\nBreakfast is ready: tea and toast\n",
};
const input = "6\n3\n4\nseven\n7\n10\n";

for (const [name, expected] of Object.entries(EXPECTED)) {
  test(`${name}.qulf runs, and its Amharic twin does the same`, async () => {
    const english = await runProgram(read(`en/${name}.qulf`), { input });
    assert.deepEqual([english.output, english.mistakes, english.exitCode], [expected, "", 0]);

    // The texts are translated, but all numbers and lines are the same.
    const amharic = await runProgram(read(`am/${name}.qulf`), { input });
    assert.equal(amharic.exitCode, 0);
    assert.equal(amharic.output.split("\n").length, expected.split("\n").length);
    if (name !== "students") assert.deepEqual(amharic.output.match(/[\d.]*\d/g), expected.match(/[\d.]*\d/g));
    assert.doesNotMatch(amharic.output, /\p{Script=Latin}/u);
  });
}

test("the examples in the folder are the ones that are tested", () => {
  for (const language of ["en", "am"]) {
    const names = readdirSync(new URL(`${language}/`, folder)).filter((name) => !name.startsWith("mistake_"));
    assert.deepEqual(names.sort(), Object.keys(EXPECTED).map((name) => `${name}.qulf`).sort());
  }
});

test("breakfast takes as long as the slowest part, not all parts", async () => {
  const { milliseconds } = await runProgram(read("en/breakfast.qulf"));
  assert.equal(milliseconds, 3000);
});

test("examples with a mistake are explained in their own language", () => {
  const explain = (path: string) => {
    const { source, language, checked, diagnostics } = understand("test.qulf", read(path));
    assert.equal(checked, undefined);
    return diagnostics.map((diagnostic) => render(diagnostic, source, language)).join("\n");
  };
  assert.match(explain("en/mistake_text.qulf"), /line 7[^]*Text +Whole[^]*joining text and a number[^]*"Total: \{total\}"/);
  assert.match(explain("en/mistake_together.qulf"), /line 6[^]*Lines 5 and 6 run at the same time, and both change total/);
  assert.match(explain("am/mistake_text.qulf"), /መስመር 7[^]*ጽሑፍ እና ቁጥር እያገናኙ ነው/);
  assert.match(explain("am/mistake_together.qulf"), /መስመር 6[^]*መስመር 5 እና 6 አብረው ይሠራሉ/);
});

test("the same program always gives the same assembly", () => {
  const assembly = () => compile(understand("test.qulf", read("en/students.qulf")), runtime).assembly;
  assert.equal(assembly(), assembly());
});
