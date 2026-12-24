import { INSTRUCTIONS, MEMORY, OPERATIONS, type Instruction, type Operation } from "./instructions.ts";

/** Assembly turned into something that can run. */
export interface Executable {
  readonly instructions: readonly Instruction[];
  /** The position of the first instruction that runs when something goes wrong. */
  readonly handler: number;
  /** What is in memory at the start, from MEMORY.data on. */
  readonly data: Uint8Array;
  /** The address of every label. */
  readonly labels: ReadonlyMap<string, number>;
}

export class AssemblyError extends Error {
  constructor(line: number, problem: string) {
    super(`Assembly line ${line}: ${problem}`);
  }
}

const REGISTERS = [
  "$zero", "$at", "$v0", "$v1", "$a0", "$a1", "$a2", "$a3",
  "$t0", "$t1", "$t2", "$t3", "$t4", "$t5", "$t6", "$t7",
  "$s0", "$s1", "$s2", "$s3", "$s4", "$s5", "$s6", "$s7",
  "$t8", "$t9", "$k0", "$k1", "$gp", "$sp", "$fp", "$ra",
];
const REGISTER_NUMBERS = new Map(REGISTERS.map((name, number) => [name, number]));
const CODES = new Map(OPERATIONS.map((name, code) => [name as string, code]));

/** Splits a line into words, texts and commas are handled, comments are left out. */
const WORDS = /"(?:[^"\\]|\\.)*"|[^\s,"#]+|#.*/gs;

interface Written {
  readonly line: number;
  readonly words: readonly string[];
}

/**
 * Reads assembly in two passes. The first finds out where everything goes, so
 * that the second knows the address of labels that come later.
 */
export function assemble(assembly: string): Executable {
  const labels = new Map<string, number>();
  const code: Written[] = [];
  const handlerCode: Written[] = [];
  const data: Written[] = [];
  let address: number = MEMORY.data;
  let section = ".text";

  const lines = assembly.split("\n");
  lines.forEach((text, index) => {
    const line = index + 1;
    const words = (text.match(WORDS) ?? []).filter((word) => !word.startsWith("#"));
    while (words[0]?.endsWith(":")) {
      const label = words.shift()!.slice(0, -1);
      if (labels.has(label)) throw new AssemblyError(line, `${label} is defined twice`);
      labels.set(label, section === ".data" ? address : MEMORY.text + 4 * code.length);
    }
    const [first] = words;
    if (first === undefined) return;
    if (first === ".data" || first === ".text" || first === ".ktext") {
      section = first;
    } else if (section === ".data") {
      address += sizeOf(words, address, line);
      data.push({ line, words });
    } else {
      (section === ".text" ? code : handlerCode).push({ line, words });
    }
  });
  if (address > MEMORY.heap) throw new AssemblyError(lines.length, "the program contains too much data");

  const memory = new Uint8Array(address - MEMORY.data);
  const view = new DataView(memory.buffer);
  let position = 0;
  for (const { line, words } of data) {
    const [directive, ...values] = words;
    const size = sizeOf(words, MEMORY.data + position, line);
    if (directive === ".ascii") memory.set(new TextEncoder().encode(JSON.parse(values[0]!) as string), position);
    if (directive === ".byte") values.forEach((value, index) => view.setUint8(position + index, Number(value)));
    if (directive === ".word") {
      if (position % 4 !== 0) throw new AssemblyError(line, ".word must be at a multiple of 4");
      values.forEach((value, index) => view.setInt32(position + 4 * index, numberOf(value, labels, line), true));
    }
    position += size;
  }

  const instructions = [...code, ...handlerCode].map((written) => decode(written, labels));
  return { instructions, handler: code.length, data: memory, labels };
}

/** How many bytes a line of data takes up. */
function sizeOf([directive, ...values]: readonly string[], address: number, line: number): number {
  switch (directive) {
    case ".word":
      return 4 * values.length;
    case ".byte":
      return values.length;
    case ".space":
      return Number(values[0]);
    case ".ascii":
      return new TextEncoder().encode(JSON.parse(values[0]!) as string).length;
    case ".align": {
      const multiple = 2 ** Number(values[0]);
      return (multiple - (address % multiple)) % multiple;
    }
    default:
      throw new AssemblyError(line, `${directive} is not known`);
  }
}

/** The value of a number, a label, or a label with a number added to it. */
function numberOf(word: string, labels: ReadonlyMap<string, number>, line: number): number {
  const number = Number(word);
  if (!Number.isNaN(number)) return number | 0;
  const [label = "", added = "0"] = word.split("+");
  const address = labels.get(label);
  if (address === undefined) throw new AssemblyError(line, `${label} does not exist`);
  return address + Number(added);
}

function decode({ line, words }: Written, labels: ReadonlyMap<string, number>): Instruction {
  const [name = "", ...operands] = words;
  const code = CODES.get(name);
  if (code === undefined) throw new AssemblyError(line, `${name} is not known`);
  const form = INSTRUCTIONS[name as Operation];
  if (operands.length !== form.length) throw new AssemblyError(line, `${name} needs ${form.length} operands`);

  const register = (word: string): number => {
    const number = word.startsWith("$f") && word !== "$fp" ? Number(word.slice(2)) : REGISTER_NUMBERS.get(word);
    if (number === undefined || Number.isNaN(number)) throw new AssemblyError(line, `${word} is not a register`);
    return number;
  };
  const instruction = { code, d: 0, s: 0, t: 0, value: 0, line };
  operands.forEach((word, index) => {
    const kind = form[index]!;
    if (kind === "d" || kind === "D") instruction.d = register(word);
    else if (kind === "s" || kind === "S") instruction.s = register(word);
    else if (kind === "t" || kind === "T") instruction.t = register(word);
    else if (kind === "c") instruction.value = Number(word.slice(1));
    else if (kind === "i") instruction.value = numberOf(word, labels, line);
    else if (kind === "l") instruction.value = (numberOf(word, labels, line) - MEMORY.text) / 4;
    else {
      // 8($sp) adds to a register. A label alone adds to $zero.
      const [, offset, base] = /^(-?\d+)\((\$\w+)\)$/.exec(word) ?? [];
      instruction.value = offset === undefined ? numberOf(word, labels, line) : Number(offset);
      instruction.s = base === undefined ? 0 : register(base);
    }
  });
  return instruction;
}
