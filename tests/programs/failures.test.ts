import assert from "node:assert/strict";
import { test } from "node:test";

import { MESSAGES, type MessageId } from "../../src/diagnostics/messages.ts";
import { SourceFile } from "../../src/diagnostics/source.ts";
import { runProgram } from "../support/run-program.ts";

/** Programs that stop, the line where they do, and the part of the line that is marked. */
const FAILURES: [id: MessageId, line: number, marked: string, program: string][] = [
  ["divisionByZero", 2, "1 / x", "x = 0\nprint(1 / x)"],
  ["divisionByZero", 2, "7 // x", "x = 0\nprint(7 // x)"],
  ["divisionByZero", 2, "7 % x", "x = 0.0\nprint(7 % x)"],
  ["divisionByZero", 3, "a / b", "fn f(a, b):\n    c = 1\n    return a / b\nprint(f(1, 2), f(1, 0))"],
  ["divisionByZero", 1, "1 / 0", "print(1 / 0)"],
  // The check comes right after a call, which can fail as well.
  ["divisionByZero", 3, "x // x", 'x = len("")\nd = {1: 2}\nprint({(x + x): 1, (x // x): 2}, d)'],
  ["resultTooLarge", 3, "x + 1", "x = 2147483647\nprint(x)\nprint(x + 1)"],
  ["resultTooLarge", 2, "-x", "x = -2147483648\nprint(-x)"],
  ["resultTooLarge", 2, "x * x", "x = 65536\nprint(x * x)"],
  ["resultTooLarge", 2, "x // -1", "x = -2147483648\nprint(x // -1)"],
  ["resultTooLarge", 2, "x += 1", "x = 2147483647\nx += 1\nprint(x)"],
  ["resultTooLarge", 1, "sum([2147483647, 1])", "print(sum([2147483647, 1]))"],
  ["resultTooLarge", 1, "10000000000.0 // 2", "print(10000000000.0 // 2)"],
  ["noSuchItem", 2, "x[3]", "x = [1, 2, 3]\nprint(x[3])"],
  ["noSuchItem", 2, "x[-4]", "x = [1, 2, 3]\nprint(x[-4])"],
  ["noSuchItem", 2, "x[0]", "x = []\nx[0] = 1"],
  ["noSuchItem", 1, '"ሰላም"[3]', 'print("ሰላም"[3])'],
  ["noSuchKey", 2, 'd["b"]', 'd = {"a": 1}\nprint(d["b"])'],
  ["noSuchKey", 2, "d.remove(1)", 'd = {"a": 1}\nd.remove(1)'],
  ["notInList", 2, "x.remove(5)", "x = [1]\nx.remove(5)"],
  ["notANumber", 1, 'Number("five")', 'print(Number("five"))'],
  ["notANumber", 1, 'Number("1e5")', 'print(Number("1e5"))'],
  ["notANumber", 1, 'Number("")', 'print(Number(""))'],
  ["noMoreInput", 1, "input()", "print(input())"],
  ["noMoreInput", 1, 'input_number("? ")', 'print(input_number("? "))'],
  ["tooDeep", 1, "count", "fn count(n):\n    return count(n + 1) + 1\nprint(count(1))"],
  ["tooDeep", 3, "print(x)", "x = [1]\nx.add(x)\nprint(x)"],
  // The method `text` is called by the runtime, not by a line of the program.
  ["divisionByZero", 4, "1 / x", 'class A:\n    x\n    fn text():\n        return "{1 / x}"\nprint([A(0)])'],
];

for (const [id, line, marked, program] of FAILURES) {
  test(`stops with ${id} at "${marked}" in ${JSON.stringify(program)}`, async () => {
    for (const optimize of [true, false]) {
      const { mistakes, exitCode } = await runProgram(program, { optimize });
      assert.equal(exitCode, 1);
      const { problem, help } = (MESSAGES[id] as () => { en: { problem: string; help: string } })().en;
      const text = new SourceFile("test.qulf", program).line(line).text;
      const marks = " ".repeat(text.indexOf(marked)) + "^".repeat([...marked].filter((c) => !/\p{M}/u.test(c)).length);
      assert.equal(mistakes, `\ntest.qulf, line ${line}\n\n    ${text}\n    ${marks}\n\n${problem}\n${help}\n`);
    }
  });
}

test("a program that uses up its memory is stopped", async () => {
  const { mistakes, exitCode } = await runProgram('x = "ab"\nwhile true:\n    x += x', { memory: 1 << 20 });
  assert.equal(exitCode, 1);
  assert.match(mistakes, /The program has no memory left/);
});

test("every message about running programs is tested", () => {
  const ids = Object.keys(MESSAGES) as MessageId[];
  const tested = new Set<MessageId>([...FAILURES.map(([id]) => id), "outOfMemory"]);
  assert.deepEqual(ids.slice(ids.indexOf("divisionByZero")).filter((id) => !tested.has(id)), []);
});

test("what was printed before the mistake stays, in the language of the program", async () => {
  const { output, mistakes } = await runProgram('አትም("ሰላም")\nሀ = 0\nአትም(1 / ሀ)');
  assert.equal(output, "ሰላም\n");
  assert.match(mistakes, /test\.qulf፣ መስመር 3\n\n {4}አትም\(1 \/ ሀ\)\n {8}\^{5}\n\nይህ በዜሮ ያካፍላል/);
});
