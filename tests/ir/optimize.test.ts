import assert from "node:assert/strict";
import { test } from "node:test";

import { compile, understand } from "../../src/compiler.ts";
import { formatIr } from "../../src/ir/format-ir.ts";
import { PROGRAMS } from "../support/damage.ts";
import { runProgram, runtime } from "../support/run-program.ts";

/** The steps of a program, without the comments. */
function stepsOf(text: string, optimize = true): string[] {
  const understood = understand("test.qulf", text);
  const { ir } = compile(understood, runtime, { optimize });
  return formatIr(ir, understood.source).split("\n").filter((line) => !line.trim().startsWith("#"));
}

test("calculations with known numbers are done while compiling", () => {
  assert.deepEqual(stepsOf("x = 2 + 3 * 4\ny = x - 4\nprint(y)"), [
    "main():",
    "    write_whole(10)",
    '    write_text("\\n")',
    "    return",
  ]);
});

test("a calculation that fails is left for the running program", () => {
  assert.ok(stepsOf("print(1 // 0)").some((line) => line.includes("1 // 0")));
  assert.ok(stepsOf("print(2147483647 + 1)").some((line) => line.includes("2147483647 + 1")));
});

test("parts that never run are left out", () => {
  const steps = stepsOf('if 1 > 2:\n    print("never")\nprint("always")');
  assert.ok(!steps.some((line) => line.includes("never")));
  assert.ok(!steps.some((line) => line.includes("if ")));
});

test("the same calculation is done only once", () => {
  const steps = stepsOf("fn f(a, b):\n    return (a * b) + (a * b)\nprint(f(2, 3))");
  assert.equal(steps.filter((line) => line.includes("*")).length, 1);
});

test("but not if something changed in between", async () => {
  const program = "fn f(list):\n    a = list[0]\n    list[0] = 5\n    return a + list[0]\nprint(f([1]))\nprint(f([2]))";
  assert.equal((await runProgram(program)).output, "6\n7\n");
});

test("optimized programs need fewer instructions", async () => {
  for (const program of PROGRAMS) {
    const options = { input: "3\n4\n7\n10\n" };
    const [fast, plain] = [await runProgram(program, options), await runProgram(program, { ...options, optimize: false })];
    assert.equal(fast.output, plain.output);
    assert.ok(fast.steps < plain.steps, `${fast.steps} is not less than ${plain.steps}`);
  }
});
