import assert from "node:assert/strict";
import { test } from "node:test";

import { AssemblyError, assemble } from "../../src/simulator/assemble.ts";
import { execute } from "../../src/simulator/execute.ts";
import { Machine, MachineError } from "../../src/simulator/machine.ts";

/** Runs instructions, and returns $v1. */
function run(code: string): number {
  const machine = new Machine(assemble(`${code}\nli $v0, 10\nsyscall`), { write() {}, now: () => 0 });
  assert.equal(machine.run(1_000).type, "finished");
  return machine.registers[3]!;
}

const MINIMUM = -2147483648;

const RESULTS: [code: string, result: number][] = [
  ["li $t0, 7\nli $t1, -2\nadd $v1, $t0, $t1", 5],
  ["li $t0, 2147483647\naddiu $v1, $t0, 1", MINIMUM],
  ["li $t0, 5\nsubu $v1, $zero, $t0", -5],
  ["li $t0, 65537\nmul $v1, $t0, $t0", 131073],
  ["li $t0, -65536\nmult $t0, $t0\nmfhi $v1", 1],
  ["li $t0, -1\nmultu $t0, $t0\nmfhi $v1", -2],
  ["li $t0, -7\nli $t1, 2\ndiv $t0, $t1\nmflo $v1", -3],
  ["li $t0, -7\nli $t1, 2\ndiv $t0, $t1\nmfhi $v1", -1],
  ["li $t0, -1\nli $t1, 1\ndivu $t0, $t1\nmflo $v1", -1],
  ["li $t0, -1\nli $t1, 10\ndivu $t0, $t1\nmflo $v1", 429496729],
  ["li $t0, -1\nli $t1, 10\ndivu $t0, $t1\nmfhi $v1", 5],
  ["li $t0, -8\nsra $v1, $t0, 1", -4],
  ["li $t0, -8\nsrl $v1, $t0, 1", 2147483644],
  ["li $t0, -1\nsltu $v1, $zero, $t0", 1],
  ["li $t0, -1\nslt $v1, $zero, $t0", 0],
  ["lui $v1, 1", 65536],
  ["li $zero, 5\nmove $v1, $zero", 0],
  ["li $t0, 3\nmtc1 $t0, $f2\ncvt.d.w $f2, $f2\nadd.d $f4, $f2, $f2\ncvt.w.d $f4, $f4\nmfc1 $v1, $f4", 6],
  [".data\n.align 3\nhalf: .word 0, 0x40040000\n.text\nldc1 $f2, half\ncvt.w.d $f2, $f2\nmfc1 $v1, $f2", 2],
  [".data\n.align 2\na: .word 1, b+4\nb: .word 7, 8\n.text\nlw $t0, a+4\nlw $v1, 0($t0)", 8],
  [".data\nbytes: .byte -1\n.text\nlbu $v1, bytes", 255],
  ["addiu $sp, $sp, -8\nli $t0, 9\nsw $t0, 4($sp)\nlw $v1, 4($sp)", 9],
  ["li $v1, 1\nloop: addiu $v1, $v1, 1\nslti $t0, $v1, 10\nbne $t0, $zero, loop", 10],
  ["jal there\nj end\nthere: li $v1, 4\njr $ra\nend:", 4],
];

for (const [code, result] of RESULTS) {
  test(`${JSON.stringify(code)} gives ${result}`, () => assert.equal(run(code), result));
}

test("a sum that is too large jumps to the handler, which knows where it happened", () => {
  const handler = ".ktext 0x80000180\nmfc0 $v1, $14\naddiu $v1, $v1, 4\nmtc0 $v1, $14\neret";
  assert.equal(run(`.text\nli $t0, 2147483647\nadd $v1, $t0, $t0\n.data\n${handler}\n.text`), 0x0040_0008);
});

test("a wrong address is a mistake of the compiler", () => {
  for (const code of ["lw $t0, 0($zero)", "lw $t0, 2($sp)", "li $t0, 0x7f000000\nsw $t0, 0($t0)", "jr $zero"]) {
    assert.throws(() => run(code), MachineError);
  }
});

test("wrong assembly is refused, with its line", () => {
  for (const [code, problem] of [
    ["nop\nfoo $t0", /^Assembly line 1: nop is not known/],
    ["\nadd $t0, $t1", /line 2: add needs 3 operands/],
    ["j nowhere", /nowhere does not exist/],
    ["a:\na:", /line 2: a is defined twice/],
    ["move $t0, $x9", /\$x9 is not a register/],
    [".data\n.byte 1\n.word 1", /line 3: .word must be at a multiple of 4/],
  ] as const) {
    assert.throws(() => assemble(code), (error) => error instanceof AssemblyError && problem.test(error.message));
  }
});

test("a machine can stop between any two instructions, and continue", () => {
  const program = assemble("li $v1, 0\nloop: addiu $v1, $v1, 1\nslti $t0, $v1, 100\nbne $t0, $zero, loop\nli $v0, 10\nsyscall");
  const machine = new Machine(program, { write() {}, now: () => 0 });
  let rounds = 1;
  while (machine.run(1).type === "running") rounds += 1;
  assert.equal(machine.registers[3], 100);
  assert.equal(machine.steps, rounds);
});

test("programs read, write, wait and end through their host", async () => {
  const program = assemble(`
.data
byte: .space 1
.text
read:
    li $v0, 14
    li $a0, 0
    la $a1, byte
    li $a2, 1
    syscall
    beq $v0, $zero, end
    move $a2, $v0
    li $v0, 15
    li $a0, 1
    syscall
    li $v0, 32
    li $a0, 5
    syscall
    j read
end:
    li $v0, 17
    li $a0, 3
    syscall`);
  const parts = ["ab", "", "ሰ"];
  let written = "";
  let time = 0;
  const { exitCode } = await execute(program, {
    write: (stream, bytes) => void (written += `${stream}:${Buffer.from(bytes).toString("hex")} `),
    read: () => Promise.resolve(parts.length > 0 ? new TextEncoder().encode(parts.shift()) : undefined),
    now: () => time,
    wait: (milliseconds) => Promise.resolve(void (time += milliseconds)),
  });
  assert.equal(written, "output:61 output:62 output:e1 output:88 output:b0 ");
  assert.deepEqual([exitCode, time], [3, 25]);
});
