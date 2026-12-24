/**
 * The instructions that the simulator knows, and what they are followed by.
 *
 * d, s, t   registers that are written (d) or read (s, t)
 * D, S, T   the same for floating point registers
 * i         a number, or the address of a label
 * m         a place in memory, such as 8($sp) or a label
 * l         a label to continue at
 * c         a register of coprocessor 0, which is about things that went wrong
 */
export const INSTRUCTIONS = {
  add: "dst",
  sub: "dst",
  addu: "dst",
  subu: "dst",
  and: "dst",
  or: "dst",
  xor: "dst",
  nor: "dst",
  slt: "dst",
  sltu: "dst",
  sllv: "dst",
  srlv: "dst",
  mul: "dst",
  addi: "dsi",
  addiu: "dsi",
  andi: "dsi",
  xori: "dsi",
  slti: "dsi",
  sltiu: "dsi",
  sll: "dsi",
  srl: "dsi",
  sra: "dsi",
  lui: "di",
  li: "di",
  la: "dm",
  move: "ds",
  mult: "st",
  multu: "st",
  div: "st",
  divu: "st",
  mfhi: "d",
  mflo: "d",
  lw: "dm",
  lbu: "dm",
  sw: "tm",
  sb: "tm",
  ldc1: "Dm",
  sdc1: "Tm",
  beq: "stl",
  bne: "stl",
  bltz: "sl",
  blez: "sl",
  bgtz: "sl",
  bgez: "sl",
  bc1t: "l",
  bc1f: "l",
  j: "l",
  jal: "l",
  jalr: "s",
  jr: "s",
  teq: "st",
  tne: "st",
  tltu: "st",
  mtc1: "tD",
  mfc1: "dS",
  mtc0: "tc",
  mfc0: "dc",
  eret: "",
  syscall: "",
  "add.d": "DST",
  "sub.d": "DST",
  "mul.d": "DST",
  "div.d": "DST",
  "abs.d": "DS",
  "neg.d": "DS",
  "mov.d": "DS",
  "cvt.d.w": "DS",
  "cvt.w.d": "DS",
  "c.eq.d": "ST",
  "c.lt.d": "ST",
  "c.le.d": "ST",
} as const;

export type Operation = keyof typeof INSTRUCTIONS;

/** Each operation as a number, which is faster to choose from than its name. */
export const OPERATIONS = Object.keys(INSTRUCTIONS) as Operation[];

/** One instruction, ready to run. What is not used is 0. */
export interface Instruction {
  readonly code: number;
  /** Register numbers. */
  readonly d: number;
  readonly s: number;
  readonly t: number;
  /** A number, an address, or the position of the instruction to continue at. */
  readonly value: number;
  /** The line of the assembly it comes from, counted from 1. */
  readonly line: number;
}

/** Where things are in memory. The same as in MARS. */
export const MEMORY = {
  text: 0x0040_0000,
  data: 0x1001_0000,
  heap: 0x1004_0000,
  /** The stack begins here and grows down. */
  stack: 0x7fff_effc,
  stackEnd: 0x8000_0000,
  stackSize: 0x40_0000,
} as const;
