import type { Executable } from "./assemble.ts";
import { INSTRUCTIONS, MEMORY, OPERATIONS, type Instruction, type Operation } from "./instructions.ts";

/** Why the machine stopped running for now. */
export type Status =
  /** It did as many instructions as it was allowed to. */
  | { readonly type: "running" }
  | { readonly type: "waiting"; readonly milliseconds: number }
  /** It needs input. Call `giveInput` or `endInput` before running it again. */
  | { readonly type: "input" }
  | { readonly type: "finished"; readonly exitCode: number };

export interface MachineOptions {
  /** Called with everything the program writes. */
  readonly write: (stream: "output" | "mistakes", bytes: Uint8Array) => void;
  /** The time in milliseconds. */
  readonly now: () => number;
  /** How many bytes the program may use for its objects. */
  readonly memoryLimit?: number;
}

/** A mistake of the compiler, not of the program that was compiled. */
export class MachineError extends Error {}

const FIRST_MEMORY = 1 << 20;
const DEFAULT_MEMORY_LIMIT = 256 << 20;

/** The number that MIPS uses for each reason to jump to the handler. */
const CAUSES = { syscall: 8, overflow: 12, trap: 13 } as const;

const [V0, A0, A1, A2, GP, SP, RA] = [2, 4, 5, 6, 28, 29, 31] as const;

const code = Object.fromEntries(OPERATIONS.map((name, index) => [name, index])) as Record<Operation, number>;

/** A small MIPS32 computer that knows the instructions and system calls that Qulf uses. */
export class Machine {
  /** How many instructions were done so far. */
  steps = 0;

  readonly #instructions: readonly Instruction[];
  readonly #handler: number;
  readonly #options: MachineOptions;

  readonly #registers = new Int32Array(32);
  /** Each decimal uses two neighbouring registers. */
  readonly #floats = new Float64Array(16);
  readonly #floatWords = new Int32Array(this.#floats.buffer);
  #hi = 0;
  #lo = 0;
  #flag = false;
  /** Which instruction comes next. */
  #position = 0;
  /** Coprocessor 0: where the last failure happened, and why. */
  #failedAt = 0;
  #cause = 0;

  // Data and objects are in one part of the memory, and the stack in another.
  #bytes = new Uint8Array(FIRST_MEMORY);
  #words = new Int32Array(this.#bytes.buffer);
  #doubles = new Float64Array(this.#bytes.buffer);
  readonly #stackBytes = new Uint8Array(MEMORY.stackSize);
  readonly #stackWords = new Int32Array(this.#stackBytes.buffer);
  readonly #stackDoubles = new Float64Array(this.#stackBytes.buffer);
  #heapEnd: number = MEMORY.heap;

  #input: Uint8Array[] = [];
  #inputPosition = 0;
  #isInputEnded = false;

  constructor({ instructions, handler, data }: Executable, options: MachineOptions) {
    this.#instructions = instructions;
    this.#handler = handler;
    this.#options = options;
    this.#bytes.set(data);
    this.#registers[SP] = MEMORY.stack;
    this.#registers[GP] = 0x1000_8000;
  }

  giveInput(bytes: Uint8Array): void {
    if (bytes.length > 0) this.#input.push(bytes);
  }

  endInput(): void {
    this.#isInputEnded = true;
  }

  /** The names and contents of the registers, to show them while a program runs. */
  get registers(): Int32Array {
    return this.#registers;
  }

  /** The line of the assembly that comes next. */
  get line(): number {
    return this.#instructions[this.#position]?.line ?? 0;
  }

  /** Does up to `limit` instructions. */
  run(limit: number): Status {
    const r = this.#registers;
    const f = this.#floats;
    const instructions = this.#instructions;
    let position = this.#position;
    let left = limit;

    /** Jumps to the handler. The program then explains what went wrong. */
    const fail = (cause: number) => {
      if (position >= this.#handler) throw new MachineError("Something went wrong in the handler");
      this.#failedAt = MEMORY.text + 4 * position;
      this.#cause = cause << 2;
      position = this.#handler;
    };

    while (left > 0) {
      const instruction = instructions[position];
      if (instruction === undefined) throw new MachineError(`There is no instruction number ${position}`);
      left -= 1;
      const { d, s, t, value } = instruction;
      const a = r[s]!;
      const b = r[t]!;
      let next = position + 1;

      switch (instruction.code) {
        case code.add:
        case code.sub:
        case code.addi: {
          const result = instruction.code === code.add ? a + b : instruction.code === code.sub ? a - b : a + value;
          if (result !== (result | 0)) {
            fail(CAUSES.overflow);
            continue;
          }
          r[d] = result;
          break;
        }
        case code.addu:
          r[d] = a + b;
          break;
        case code.subu:
          r[d] = a - b;
          break;
        case code.addiu:
          r[d] = a + value;
          break;
        case code.and:
          r[d] = a & b;
          break;
        case code.or:
          r[d] = a | b;
          break;
        case code.xor:
          r[d] = a ^ b;
          break;
        case code.nor:
          r[d] = ~(a | b);
          break;
        case code.andi:
          r[d] = a & value;
          break;
        case code.xori:
          r[d] = a ^ value;
          break;
        case code.slt:
          r[d] = a < b ? 1 : 0;
          break;
        case code.sltu:
          r[d] = a >>> 0 < b >>> 0 ? 1 : 0;
          break;
        case code.slti:
          r[d] = a < value ? 1 : 0;
          break;
        case code.sltiu:
          r[d] = a >>> 0 < value >>> 0 ? 1 : 0;
          break;
        case code.sll:
          r[d] = a << value;
          break;
        case code.srl:
          r[d] = a >>> value;
          break;
        case code.sra:
          r[d] = a >> value;
          break;
        case code.sllv:
          r[d] = a << (b & 31);
          break;
        case code.srlv:
          r[d] = a >>> (b & 31);
          break;
        case code.lui:
          r[d] = value << 16;
          break;
        case code.li:
          r[d] = value;
          break;
        case code.la:
          r[d] = a + value;
          break;
        case code.move:
          r[d] = a;
          break;
        case code.mul:
          r[d] = Math.imul(a, b);
          break;
        case code.mult: {
          const product = BigInt(a) * BigInt(b);
          this.#lo = Number(BigInt.asIntN(32, product));
          this.#hi = Number(BigInt.asIntN(32, product >> 32n));
          break;
        }
        case code.multu:
          this.#lo = Math.imul(a, b);
          this.#hi = Number((BigInt(a >>> 0) * BigInt(b >>> 0)) >> 32n) | 0;
          break;
        case code.div:
          if (b === 0) break;
          this.#lo = (a / b) | 0;
          this.#hi = a % b | 0;
          break;
        case code.divu:
          if (b === 0) break;
          this.#lo = ((a >>> 0) / (b >>> 0)) | 0;
          this.#hi = (a >>> 0) % (b >>> 0) | 0;
          // The quotient can be too large for the conversion above.
          if (a < 0) this.#lo = Math.floor((a >>> 0) / (b >>> 0)) >>> 0 | 0;
          break;
        case code.mfhi:
          r[d] = this.#hi;
          break;
        case code.mflo:
          r[d] = this.#lo;
          break;

        case code.lw: {
          const address = (a + value) >>> 0;
          if (address & 3) this.#wrongAddress(address, instruction);
          const stack = address - (MEMORY.stackEnd - MEMORY.stackSize);
          const found = stack >= 0 ? this.#stackWords[stack >> 2] : this.#words[(address - MEMORY.data) >> 2];
          if (found === undefined) this.#wrongAddress(address, instruction);
          r[d] = found!;
          break;
        }
        case code.sw: {
          const address = (a + value) >>> 0;
          if (address & 3) this.#wrongAddress(address, instruction);
          const stack = address - (MEMORY.stackEnd - MEMORY.stackSize);
          if (stack >= 0 && stack < MEMORY.stackSize) this.#stackWords[stack >> 2] = b;
          else if (address >= MEMORY.data && address < this.#heapEnd) this.#words[(address - MEMORY.data) >> 2] = b;
          else this.#wrongAddress(address, instruction);
          break;
        }
        case code.lbu: {
          const address = (a + value) >>> 0;
          const stack = address - (MEMORY.stackEnd - MEMORY.stackSize);
          const found = stack >= 0 ? this.#stackBytes[stack] : this.#bytes[address - MEMORY.data];
          if (found === undefined) this.#wrongAddress(address, instruction);
          r[d] = found!;
          break;
        }
        case code.sb: {
          const address = (a + value) >>> 0;
          if (address < MEMORY.data || address >= this.#heapEnd) this.#wrongAddress(address, instruction);
          this.#bytes[address - MEMORY.data] = b;
          break;
        }
        case code.ldc1: {
          const address = (a + value) >>> 0;
          if (address & 7) this.#wrongAddress(address, instruction);
          const stack = address - (MEMORY.stackEnd - MEMORY.stackSize);
          const found = stack >= 0 ? this.#stackDoubles[stack >> 3] : this.#doubles[(address - MEMORY.data) >> 3];
          if (found === undefined) this.#wrongAddress(address, instruction);
          f[d >> 1] = found!;
          break;
        }
        case code.sdc1: {
          const address = (a + value) >>> 0;
          if (address & 7) this.#wrongAddress(address, instruction);
          const stack = address - (MEMORY.stackEnd - MEMORY.stackSize);
          if (stack >= 0 && stack < MEMORY.stackSize) this.#stackDoubles[stack >> 3] = f[t >> 1]!;
          else if (address >= MEMORY.data && address < this.#heapEnd) this.#doubles[(address - MEMORY.data) >> 3] = f[t >> 1]!;
          else this.#wrongAddress(address, instruction);
          break;
        }

        case code.beq:
          if (a === b) next = value;
          break;
        case code.bne:
          if (a !== b) next = value;
          break;
        case code.bltz:
          if (a < 0) next = value;
          break;
        case code.blez:
          if (a <= 0) next = value;
          break;
        case code.bgtz:
          if (a > 0) next = value;
          break;
        case code.bgez:
          if (a >= 0) next = value;
          break;
        case code.bc1t:
          if (this.#flag) next = value;
          break;
        case code.bc1f:
          if (!this.#flag) next = value;
          break;
        case code.j:
          next = value;
          break;
        case code.jal:
          r[RA] = MEMORY.text + 4 * next;
          next = value;
          break;
        case code.jalr:
          r[RA] = MEMORY.text + 4 * next;
          next = (a - MEMORY.text) / 4;
          break;
        case code.jr:
          next = (a - MEMORY.text) / 4;
          break;

        case code.teq:
        case code.tne:
        case code.tltu: {
          const isTrue =
            instruction.code === code.teq ? a === b : instruction.code === code.tne ? a !== b : a >>> 0 < b >>> 0;
          if (isTrue) {
            fail(CAUSES.trap);
            continue;
          }
          break;
        }
        case code.mtc1:
          this.#floatWords[d] = b;
          break;
        case code.mfc1:
          r[d] = this.#floatWords[s]!;
          break;
        case code.mtc0:
          if (value === 14) this.#failedAt = b;
          break;
        case code.mfc0:
          r[d] = value === 14 ? this.#failedAt : this.#cause;
          break;
        case code.eret:
          next = (this.#failedAt - MEMORY.text) / 4;
          break;

        case code["add.d"]:
          f[d >> 1] = f[s >> 1]! + f[t >> 1]!;
          break;
        case code["sub.d"]:
          f[d >> 1] = f[s >> 1]! - f[t >> 1]!;
          break;
        case code["mul.d"]:
          f[d >> 1] = f[s >> 1]! * f[t >> 1]!;
          break;
        case code["div.d"]:
          f[d >> 1] = f[s >> 1]! / f[t >> 1]!;
          break;
        case code["abs.d"]:
          f[d >> 1] = Math.abs(f[s >> 1]!);
          break;
        case code["neg.d"]:
          f[d >> 1] = -f[s >> 1]!;
          break;
        case code["mov.d"]:
          f[d >> 1] = f[s >> 1]!;
          break;
        case code["cvt.d.w"]:
          f[d >> 1] = this.#floatWords[s]!;
          break;
        case code["cvt.w.d"]:
          this.#floatWords[d] = roundToEven(f[s >> 1]!);
          break;
        case code["c.eq.d"]:
          this.#flag = f[s >> 1] === f[t >> 1];
          break;
        case code["c.lt.d"]:
          this.#flag = f[s >> 1]! < f[t >> 1]!;
          break;
        case code["c.le.d"]:
          this.#flag = f[s >> 1]! <= f[t >> 1]!;
          break;

        case code.syscall: {
          const status = this.#systemCall();
          if (status === "failed") {
            fail(CAUSES.syscall);
            continue;
          }
          if (status?.type === "input") next = position; // try again once there is input
          if (status) {
            this.#position = next;
            this.steps += limit - left;
            return status;
          }
          break;
        }
        default:
          throw new MachineError(`${OPERATIONS[instruction.code]} cannot be run`);
      }
      r[0] = 0;
      position = next;
    }
    this.#position = position;
    this.steps += limit;
    return { type: "running" };
  }

  #systemCall(): Status | "failed" | undefined {
    const r = this.#registers;
    switch (r[V0]) {
      case 9: {
        const size = r[A0]!;
        const limit = this.#options.memoryLimit ?? DEFAULT_MEMORY_LIMIT;
        if (size < 0 || this.#heapEnd + size - MEMORY.heap > limit) return "failed";
        r[V0] = this.#heapEnd;
        this.#heapEnd += size;
        this.#makeRoom(this.#heapEnd - MEMORY.data);
        return undefined;
      }
      case 10:
        return { type: "finished", exitCode: 0 };
      case 17:
        return { type: "finished", exitCode: r[A0]! };
      case 14: {
        const [first] = this.#input;
        if (first === undefined) {
          if (!this.#isInputEnded) return { type: "input" };
          r[V0] = 0;
          return undefined;
        }
        this.#bytes[(r[A1]! >>> 0) - MEMORY.data] = first[this.#inputPosition++]!;
        if (this.#inputPosition === first.length) {
          this.#input.shift();
          this.#inputPosition = 0;
        }
        r[V0] = 1;
        return undefined;
      }
      case 15: {
        const start = (r[A1]! >>> 0) - MEMORY.data;
        this.#options.write(r[A0] === 2 ? "mistakes" : "output", this.#bytes.slice(start, start + r[A2]!));
        r[V0] = r[A2]!;
        return undefined;
      }
      case 30: {
        const time = this.#options.now();
        r[A0] = time | 0;
        r[A1] = Math.floor(time / 2 ** 32);
        return undefined;
      }
      case 32:
        return { type: "waiting", milliseconds: r[A0]! };
      default:
        throw new MachineError(`System call ${r[V0]} is not known`);
    }
  }

  #makeRoom(size: number): void {
    if (size <= this.#bytes.length) return;
    let larger = this.#bytes.length;
    while (larger < size) larger *= 2;
    const bytes = new Uint8Array(larger);
    bytes.set(this.#bytes);
    this.#bytes = bytes;
    this.#words = new Int32Array(bytes.buffer);
    this.#doubles = new Float64Array(bytes.buffer);
  }

  #wrongAddress(address: number, { code: operation, line }: Instruction): never {
    const name = OPERATIONS[operation]!;
    throw new MachineError(`${name} ${INSTRUCTIONS[name]} on line ${line} uses the wrong address 0x${address.toString(16)}`);
  }
}

/** How the processor turns a decimal into a whole number: to the nearest, and from the middle to the even one. */
function roundToEven(value: number): number {
  const down = Math.floor(value);
  const rest = value - down;
  const rounded = rest < 0.5 || (rest === 0.5 && down % 2 === 0) ? down : down + 1;
  if (Number.isNaN(rounded)) return 0;
  return Math.max(-2_147_483_648, Math.min(2_147_483_647, rounded));
}
