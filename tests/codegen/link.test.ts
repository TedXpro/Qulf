import assert from "node:assert/strict";
import { test } from "node:test";

import { Runtime } from "../../src/codegen/link.ts";
import { compile, understand } from "../../src/compiler.ts";
import { loadRuntime } from "../../src/runtime/load.ts";
import { assemble } from "../../src/simulator/assemble.ts";
import { runProgram, runtime } from "../support/run-program.ts";

const SMALL = `# About the file.

# first: needs the second
.globl first
.text
first:
    jal second
    la $a0, words
    jr $ra

.globl second
.text
second:
    add $v0, $a0, $a1    # third is only mentioned here
    jr $ra

.globl third
.text
third:
    la $a0, from_the_compiler
    jr $ra

.globl words
.data
words: .ascii "third"
`;

test("only the parts that are needed are used", () => {
  const { used, missing, text, data } = new Runtime(SMALL).link(["first"]);
  assert.deepEqual([...used].sort(), ["first", "second", "words"]);
  assert.equal(missing.size, 0);
  assert.match(text[0]!, /^# first: needs the second\nfirst:/);
  assert.deepEqual(data, ['words: .ascii "third"']);
});

test("labels that nobody defines are reported", () => {
  assert.deepEqual([...new Runtime(SMALL).link(["third", "fourth"]).missing].sort(), ["fourth", "from_the_compiler"]);
});

test("a routine can fail if it, or one it needs, can", () => {
  const small = new Runtime(SMALL);
  assert.deepEqual(["first", "second", "third"].map((name) => small.canFail(name)), [true, true, false]);
  // The order of the questions does not matter.
  assert.equal(new Runtime(SMALL).canFail("second"), true);
});

test("the whole runtime is well-formed, and explained", () => {
  const assembly = loadRuntime();
  const names = [...assembly.matchAll(/^\.globl (\S+)/gm)].map(([, name]) => name!);
  assert.equal(new Set(names).size, names.length);
  const { data, text, missing } = runtime.link(names);
  // What is missing comes from the compiler: messages, the words of the language, and the table of places.
  for (const name of missing) assert.match(name, /^(message|text|place)_\w+$|^places$/);
  const provided = [...missing].map((name) => `${name}: .word 0`);
  assert.doesNotThrow(() => assemble(["main:", ".data", ...provided, ...data.map((part) => `.align 3\n${part}`), ".text", ...text].join("\n")));
});

test("no character of a program can end a line of the assembly", async () => {
  const odd = "\r \u0085 \u2028 \u2029 \f # \"";
  const program = `x =\r 0 # ${odd}\nprint("\u2028\u0085\r|") # ${odd}\nprint(1 / x) # ${odd}`;
  const { assembly } = compile(understand("a\nb.qulf", program), runtime);
  assert.doesNotMatch(assembly, /[^\n\P{Cc}]|[\u2028\u2029]/u);
  const { output, mistakes } = await runProgram(program);
  assert.equal(output, "\u2028\u0085\r|\n");
  assert.match(mistakes, /line 3\n[^]*divides by zero/);
});

test("a small program stays small", () => {
  const { assembly } = compile(understand("test.qulf", 'print("Hi")'), runtime);
  assert.ok(assembly.split("\n").length < 100, assembly);
  assert.doesNotMatch(assembly, /list|dictionary|decimal/);
});
