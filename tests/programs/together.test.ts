import assert from "node:assert/strict";
import { test } from "node:test";

import { runProgram } from "../support/run-program.ts";

const WAIT = 'fn work(name, seconds):\n    pause(seconds)\n    print("{name} is done")\n    return name\n';

test("lines wait at the same time, and finish in the order of their time", async () => {
  const program = `${WAIT}together:\n    a = work("a", 3)\n    b = work("b", 1.5)\n    c = work("c", 2)\nprint(a, b, c)\n`;
  const { output, milliseconds } = await runProgram(program);
  assert.equal(output, "b is done\nc is done\na is done\na b c\n");
  assert.equal(milliseconds, 3000);
});

test("a line can be a whole block, with its own variables", async () => {
  const program =
    "a = 0\nb = 0.5\ntogether:\n    for i in 1 to 3:\n        a += i\n        pause(1)\n    repeat 2 times:\n        b = b * 2\n        pause(2)\nprint(a, b)\n";
  const { output, milliseconds } = await runProgram(program);
  assert.deepEqual([output, milliseconds], ["6 2.0\n", 4000]);
});

test("together works inside functions, loops and other together blocks", async () => {
  const program = `${WAIT}fn both(n):
    together:
        x = work("x{n}", n)
        together:
            y = work("y{n}", n + 1)
            pause(n + 2)
    return [x, y]
for i in 1 to 2:
    print(both(i))
together:
    p = both(1)
    q = both(4)
print(p, q)
`;
  const { output, milliseconds } = await runProgram(program);
  assert.equal(
    output,
    'x1 is done\ny1 is done\n["x1", "y1"]\nx2 is done\ny2 is done\n["x2", "y2"]\n' +
      'x1 is done\ny1 is done\nx4 is done\ny4 is done\n["x1", "y1"] ["x4", "y4"]\n',
  );
  assert.equal(milliseconds, 3000 + 4000 + 6000);
});

test("many blocks after each other do not use more and more memory", async () => {
  const program = "x = 0\ny = 0\nrepeat 500 times:\n    together:\n        x += 1\n        y += 2\nprint(x, y)\n";
  assert.equal((await runProgram(program, { memory: 4 << 20 })).output, "500 1000\n");
});

test("a mistake in one line stops the whole program", async () => {
  const program = `${WAIT}zero = 0\ntogether:\n    a = work("a", 1)\n    b = 1 / zero\nprint(a, b)\n`;
  const { exitCode, mistakes } = await runProgram(program);
  assert.equal(exitCode, 1);
  assert.match(mistakes, /line 8\n[^]*divides by zero/);
});

test("endless recursion is noticed inside together as well", async () => {
  const { exitCode, mistakes } = await runProgram(
    "fn f(n):\n    return f(n + 1) + 1\ntogether:\n    a = f(1)\n    b = 1\nprint(a, b)\n",
  );
  assert.equal(exitCode, 1);
  assert.match(mistakes, /line 1\n[^]*calls itself too many times/);
});
