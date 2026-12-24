import { MARGIN, TAB, width } from "../diagnostics/diagnostic.ts";
import { MESSAGES, RUNTIME_WORDS, type MessageId } from "../diagnostics/messages.ts";
import type { SourceFile, Span } from "../diagnostics/source.ts";
import type { Language } from "../language/vocabulary.ts";
import {
  isRegister,
  shapeOf,
  type Block,
  type Comparison,
  type End,
  type IrFunction,
  type IrProgram,
  type Operand,
  type Register,
  type Step,
} from "../ir/ir.ts";
import { liveAtEnd } from "../ir/liveness.ts";
import { DataSection, inComment } from "./data.ts";
import type { Runtime } from "./link.ts";
import { allocateRegisters, type Allocation, type Place } from "./registers.ts";

/** Phase 5: writes the steps as MIPS32 assembly, and adds the parts of the runtime they use. */
export function generate(program: IrProgram, source: SourceFile, language: Language, runtime: Runtime): string {
  return new Generator(program, source, language, runtime).run();
}

/** A place in the program where something can go wrong while it runs. */
interface FailurePlace {
  readonly label: string;
  readonly message: MessageId | undefined;
  readonly span: Span;
}

/** What all functions of a program share. */
interface Shared {
  readonly data: DataSection;
  readonly runtime: Runtime;
  readonly source: SourceFile;
  /** The label of each function, class and global variable. */
  readonly labels: ReadonlyMap<string, string>;
  readonly routines: Set<string>;
  readonly failures: FailurePlace[];
}

/** How much of the stack a program may use before it is stopped. */
const STACK_SIZE = 1_000_000;

class Generator {
  readonly #program: IrProgram;
  readonly #language: Language;
  readonly #shared: Shared;

  constructor(program: IrProgram, source: SourceFile, language: Language, runtime: Runtime) {
    this.#program = program;
    this.#language = language;
    this.#shared = {
      data: new DataSection(),
      runtime,
      source,
      labels: makeLabels(program),
      routines: new Set(),
      failures: [],
    };
  }

  run(): string {
    const { functions, classes, globals } = this.#program;
    const { data, labels, routines, runtime, source } = this.#shared;
    const text = functions.flatMap((irFunction, index) => ["", ...new FunctionWriter(this.#shared, irFunction, index === 0).run()]);

    for (const { name, shape } of globals) data.global(labels.get(`global ${name}`)!, shape === "decimal");
    for (const info of classes) {
      const parent = info.parent && labels.get(`class ${info.parent}`);
      data.class(info, labels.get(`class ${info.name}`)!, parent, info.textMethod && labels.get(`function ${info.textMethod}`));
    }

    // Failed instructions, and running out of memory, end up at the handler.
    const needsHandler = this.#shared.failures.length > 0 || runtime.link(routines).used.has("allocate");
    if (needsHandler) routines.add("stopped");
    const linked = runtime.link(routines);
    const places = linked.missing.has("places") ? this.#writePlaces() : [];
    this.#provide(linked.missing);

    return [
      `# ${inComment(source.name)}, compiled by Qulf`,
      "",
      ".data",
      ...data.lines,
      ...places,
      ...linked.data,
      "",
      ".text",
      ...text,
      "",
      "# ------------------------------------------------------------- the runtime",
      "",
      linked.text.join("\n\n"),
      ...(needsHandler ? HANDLER : []),
      "",
    ].join("\n");
  }

  /** The table that says which line of the program an address belongs to. */
  #writePlaces(): string[] {
    const { data, source } = this.#shared;
    const rows = this.#shared.failures.map(({ label, message, span }) => {
      const number = source.lineAt(span.start);
      const line = source.line(number);
      const start = span.start - line.start;
      const marked = line.text.slice(start, Math.max(start, Math.min(span.end - line.start, line.text.length)));
      const written = data.text(line.text.replaceAll("\t", TAB));
      const column = MARGIN.length + width(line.text.slice(0, start));
      return `    .word ${[label, message ? `message_${message}` : 0, number, written, column, Math.max(1, width(marked))].join(", ")}`;
    });
    for (const { message } of this.#shared.failures) if (message) this.#provide([`message_${message}`]);
    return [".align 2", "places:", ...rows, "    .word 0"];
  }

  /** Adds the texts that the runtime uses, in the language of the program. */
  #provide(labels: Iterable<string>): void {
    const { data, source } = this.#shared;
    const language = this.#language;
    const texts: Record<string, string> = {
      place_start: language === "am" ? `\n${source.name}፣ መስመር ` : `\n${source.name}, line `,
      place_line: `\n\n${MARGIN}`,
      place_marks: "\n",
    };
    for (const label of labels) {
      if (label === "places") continue;
      const [, kind, name] = /^(message|text)_(.*)$/.exec(label) ?? [];
      if (kind === "message") {
        const { problem, help } = (MESSAGES[name as MessageId] as () => Record<Language, { problem: string; help: string }>)()[language];
        data.text(`${problem}\n${help}`, label);
      } else if (kind === "text") {
        data.text(RUNTIME_WORDS[name as keyof typeof RUNTIME_WORDS][language], label);
      } else if (label in texts) {
        data.text(texts[label]!, label);
      } else {
        throw new Error(`The runtime needs ${label}, which does not exist`);
      }
    }
  }
}

/** Runs when the processor cannot do an instruction. It continues at `stopped`. */
const HANDLER = [
  "",
  "# The processor jumps here when it cannot do an instruction.",
  ".ktext 0x80000180",
  "    mfc0 $k0, $14                   # where it happened",
  "    mfc0 $k1, $13                   # and why",
  "    andi $k1, $k1, 0x7c",
  "    la $t0, stopped",
  "    mtc0 $t0, $14",
  "    eret",
];

/** Names that are safe to use in assembly, where `add` would be an instruction. */
function makeLabels({ functions, classes, globals }: IrProgram): Map<string, string> {
  const labels = new Map<string, string>();
  const taken = new Set<string>(["main"]);
  const add = (kind: string, prefix: string, name: string) => {
    const base = `${prefix}_${name.replaceAll(/[^\p{L}\p{M}\p{N}_]+/gu, "_")}`;
    let label = base;
    for (let count = 2; taken.has(label); count++) label = `${base}_${count}`;
    taken.add(label);
    labels.set(`${kind} ${name}`, label);
  };
  functions.forEach(({ name }, index) => (index === 0 ? labels.set(`function ${name}`, "main") : add("function", "fn", name)));
  for (const { name } of classes) add("class", "class", name);
  for (const { name } of globals) add("global", "global", name);
  return labels;
}

const WORD_ARGUMENTS = ["$a0", "$a1", "$a2", "$a3"];
const DECIMAL_ARGUMENTS = ["$f12", "$f14"];

/** Finds the register for each argument. The others go on the stack, 8 bytes each. */
function placeArguments(shapes: readonly string[]): (string | number)[] {
  let words = 0;
  let decimals = 0;
  let onStack = 0;
  return shapes.map((shape) => {
    const register = shape === "decimal" ? DECIMAL_ARGUMENTS[decimals++] : WORD_ARGUMENTS[words++];
    return register ?? 8 * onStack++;
  });
}

class FunctionWriter {
  readonly #shared: Shared;
  readonly #function: IrFunction;
  readonly #isMain: boolean;
  readonly #label: string;
  readonly #allocation: Allocation;
  readonly #lines: string[] = [];
  #localLabels = 0;

  // The frame, from low to high addresses: arguments for other functions,
  // values without a register, saved registers, and the return address.
  readonly #slotsStart: number;
  readonly #savedStart: number;
  readonly #frame: number;

  constructor(shared: Shared, irFunction: IrFunction, isMain: boolean) {
    this.#shared = shared;
    this.#function = irFunction;
    this.#isMain = isMain;
    this.#label = shared.labels.get(`function ${irFunction.name}`)!;
    this.#allocation = allocateRegisters(irFunction);

    let argumentsSize = 0;
    for (const { steps } of irFunction.blocks) {
      for (const step of steps) {
        if (step.op !== "call") continue;
        const onStack = placeArguments(step.arguments.map(shapeOf)).filter((place) => typeof place === "number");
        argumentsSize = Math.max(argumentsSize, 8 * onStack.length);
      }
    }
    const { slots, saved, hasCalls } = this.#allocation;
    this.#slotsStart = argumentsSize;
    this.#savedStart = argumentsSize + 8 * slots;
    this.#frame = this.#savedStart + (isMain ? 0 : 8 * saved.length + (hasCalls ? 8 : 0));
  }

  run(): string[] {
    const { blocks, name, parameters } = this.#function;
    this.#lines.push(`# ${name}(${parameters.map((parameter) => parameter.name).join(", ")})`, `${this.#label}:`);
    this.#writeStart();
    const atEnd = liveAtEnd(blocks);
    blocks.forEach((block, index) => {
      if (index > 0) this.#lines.push(`${this.#blockLabel(block)}:`);
      // A comparison that only decides where to go needs no register for its result.
      const { end } = block;
      const last = block.steps.at(-1);
      const decides =
        end.op === "branch" && last?.op === "compare" && isRegister(end.condition) &&
        last.to.id === end.condition.id && !atEnd.get(block)!.has(last.to.id);
      for (const step of decides ? block.steps.slice(0, -1) : block.steps) this.#step(step);
      if (decides) this.#branchOn(last, end, blocks[index + 1]);
      else this.#end(end, blocks[index + 1]);
    });
    return this.#lines;
  }

  // -------------------------------------------------- beginning and ending

  #writeStart(): void {
    const { saved, hasCalls } = this.#allocation;
    if (this.#isMain) {
      this.#write("srl $sp, $sp, 3");
      this.#write("sll $sp, $sp, 3");
      this.#write(`li $gp, ${STACK_SIZE}`);
      this.#write("subu $gp, $sp, $gp", "as deep as the stack may go");
      if (this.#frame > 0) this.#write(`addiu $sp, $sp, -${this.#frame}`);
    } else if (this.#frame > 0) {
      this.#write(`addiu $sp, $sp, -${this.#frame}`);
      if (hasCalls) {
        this.#mark("tooDeep", this.#function.span!);
        this.#write("tltu $sp, $gp");
        this.#write(`sw $ra, ${this.#frame - 8}($sp)`);
      }
      saved.forEach((register, index) => {
        this.#write(`${register.startsWith("$f") ? "sdc1" : "sw"} ${register}, ${this.#savedStart + 8 * index}($sp)`);
      });
    }

    const { parameters } = this.#function;
    placeArguments(parameters.map(({ shape }) => shape)).forEach((from, index) => {
      const parameter = parameters[index]!;
      const isDecimal = parameter.shape === "decimal";
      const to = this.#target(parameter, isDecimal ? "$f0" : "$t8");
      if (typeof from === "number") this.#write(`${isDecimal ? "ldc1" : "lw"} ${to}, ${this.#frame + from}($sp)`);
      else this.#move(to, from);
      this.#finish(parameter, to);
    });
  }

  #writeReturn(): void {
    if (this.#isMain) {
      this.#write("li $v0, 10");
      this.#write("syscall");
      return;
    }
    const { saved, hasCalls } = this.#allocation;
    if (this.#frame > 0) {
      if (hasCalls) this.#write(`lw $ra, ${this.#frame - 8}($sp)`);
      saved.forEach((register, index) => {
        this.#write(`${register.startsWith("$f") ? "ldc1" : "lw"} ${register}, ${this.#savedStart + 8 * index}($sp)`);
      });
      this.#write(`addiu $sp, $sp, ${this.#frame}`);
    }
    this.#write("jr $ra");
  }

  #end(end: End, next: Block | undefined): void {
    switch (end.op) {
      case "jump":
        if (end.to !== next) this.#write(`j ${this.#blockLabel(end.to)}`);
        return;
      case "branch":
        this.#branch("bne", `${this.#word(end.condition, "$t8")}, $zero`, end, next);
        return;
      case "return":
        if (end.value) this.#loadInto(shapeOf(end.value) === "decimal" ? "$f0" : "$v0", end.value);
        this.#writeReturn();
        return;
      case "never":
        return;
    }
  }

  /** Writes a branch, and leaves out the jump to a block that comes next anyway. */
  #branch(instruction: string, operands: string, { yes, no }: End & { op: "branch" }, next: Block | undefined): void {
    const go = (name: string, to: Block) => this.#write(`${name} ${operands}${operands === "" ? "" : ", "}${this.#blockLabel(to)}`);
    if (yes === next) return go(OPPOSITES[instruction]!, no);
    go(instruction, yes);
    if (no !== next) this.#write(`j ${this.#blockLabel(no)}`);
  }

  #branchOn({ operator, left, right }: Step & { op: "compare" }, end: End & { op: "branch" }, next: Block | undefined): void {
    if (shapeOf(left) === "decimal") {
      const isTrue = this.#compareDecimals(operator, left, right);
      this.#branch(isTrue ? "bc1t" : "bc1f", "", end, next);
      return;
    }
    if (operator === "==" || operator === "!=") {
      this.#branch(operator === "==" ? "beq" : "bne", `${this.#word(left, "$t8")}, ${this.#word(right, "$t9")}`, end, next);
      return;
    }
    if (right.type === "whole" && right.value === 0) {
      const names = { "<": "bltz", "<=": "blez", ">": "bgtz", ">=": "bgez" };
      this.#branch(names[operator], this.#word(left, "$t8"), end, next);
      return;
    }
    const isTrue = this.#less(operator, left, right, "$t8");
    this.#branch(isTrue ? "bne" : "beq", "$t8, $zero", end, next);
  }

  // --------------------------------------------------------------- steps

  #step(step: Step): void {
    switch (step.op) {
      case "line": {
        const { source } = this.#shared;
        const number = source.lineAt(step.span.start);
        this.#lines.push(`    # ${number}: ${inComment(source.line(number).text.trim())}`);
        return;
      }
      case "copy": {
        const to = this.#target(step.to, step.to.shape === "decimal" ? "$f0" : "$t8");
        this.#loadInto(to, step.from);
        this.#finish(step.to, to);
        return;
      }
      case "arithmetic":
        return step.to.shape === "decimal" ? this.#decimalArithmetic(step) : this.#wholeArithmetic(step);
      case "compare":
        return this.#compare(step);
      case "convert":
        return this.#convert(step.to, step.from);
      case "load":
        return this.#loadFrom(step.to, `${step.offset}(${this.#word(step.object, "$t8")})`);
      case "store": {
        const isDecimal = shapeOf(step.value) === "decimal";
        const value = isDecimal ? this.#decimal(step.value, "$f0") : this.#word(step.value, "$t9");
        this.#write(`${isDecimal ? "sdc1" : "sw"} ${value}, ${step.offset}(${this.#word(step.object, "$t8")})`);
        return;
      }
      case "item": {
        const list = this.#word(step.list, "$t8");
        const index = this.#word(step.index, "$t9");
        this.#write(`sll $t9, ${index}, 2`);
        this.#write(`lw $t8, 12(${list})`);
        this.#write("addu $t8, $t8, $t9");
        return this.#loadFrom(step.to, "0($t8)");
      }
      case "loadGlobal":
        return this.#loadFrom(step.to, this.#shared.labels.get(`global ${step.name}`)!);
      case "storeGlobal": {
        const label = this.#shared.labels.get(`global ${step.name}`)!;
        if (shapeOf(step.value) === "decimal") this.#write(`sdc1 ${this.#decimal(step.value, "$f0")}, ${label}`);
        else this.#write(`sw ${this.#word(step.value, "$t8")}, ${label}`);
        return;
      }
      case "call":
        return this.#call(this.#shared.labels.get(`function ${step.name}`)!, step.arguments, step.to);
      case "runtime":
        return this.#callRuntime(step.name, step.arguments, step.to, step.span);
    }
  }

  #wholeArithmetic({ operator, to, left, right, span }: Step & { op: "arithmetic" }): void {
    const target = this.#target(to, "$t8");
    switch (operator) {
      case "+":
      case "-": {
        // One side of an addition can be part of the instruction.
        const isSwapped = operator === "+" && left.type === "whole";
        const [first, second] = isSwapped ? [right, left] : [left, right];
        const a = this.#word(first, "$t8");
        const added = second.type === "whole" ? (operator === "+" ? second.value : -second.value) : NaN;
        const b = isSmall(added) ? String(added) : this.#word(second, "$t9");
        this.#mark("resultTooLarge", span);
        this.#write(`${isSmall(added) ? "addi" : operator === "+" ? "add" : "sub"} ${target}, ${a}, ${b}`);
        break;
      }
      case "*": {
        this.#write(`mult ${this.#word(left, "$t8")}, ${this.#word(right, "$t9")}`);
        this.#write(`mflo ${target}`);
        this.#write("mfhi $v1", "must only repeat the sign");
        this.#write(`sra $t9, ${target}, 31`);
        this.#mark("resultTooLarge", span);
        this.#write("tne $v1, $t9");
        break;
      }
      case "//":
      case "%":
        this.#divideDown(operator, target, left, right, span);
    }
    this.#finish(to, target);
  }

  /** Division that rounds down. The processor rounds towards zero, which differs for negative numbers. */
  #divideDown(operator: "//" | "%", target: string, left: Operand, right: Operand, span: Span): void {
    const constant = right.type === "whole" ? right.value : undefined;
    const a = this.#word(left, "$t8");
    const power = constant === undefined || constant <= 0 ? NaN : Math.log2(constant);
    if (Number.isInteger(power) && (operator === "//" || constant! <= 0x10000)) {
      // Shifting and masking bits are much faster, and always round down.
      this.#write(operator === "//" ? `sra ${target}, ${a}, ${power}` : `andi ${target}, ${a}, ${constant! - 1}`);
      return;
    }

    const b = this.#word(right, "$t9");
    const done = this.#newLabel();
    if (constant === undefined || constant === 0) {
      this.#mark("divisionByZero", span);
      this.#write(`teq ${b}, $zero`);
    }
    if (operator === "//" && (constant === undefined || constant === -1)) {
      // The smallest number divided by -1 is the only result that can be too large.
      const other = this.#newLabel();
      this.#write("li $v1, -1");
      this.#write(`bne ${b}, $v1, ${other}`);
      this.#mark("resultTooLarge", span);
      this.#write(`sub $v0, $zero, ${a}`);
      this.#write(`j ${done}`);
      this.#lines.push(`${other}:`);
    }
    this.#write(`div ${a}, ${b}`);
    this.#write("mflo $v0");
    this.#write("mfhi $v1");
    if (operator === "%") this.#write("move $v0, $v1");
    this.#write(`beq $v1, $zero, ${done}`);
    this.#write(`xor $v1, $v1, ${b}`);
    this.#write(`bgez $v1, ${done}`);
    this.#write(operator === "%" ? `addu $v0, $v0, ${b}` : "addiu $v0, $v0, -1");
    this.#lines.push(`${done}:`);
    this.#write(`move ${target}, $v0`);
  }

  #decimalArithmetic({ operator, to, left, right, span }: Step & { op: "arithmetic" }): void {
    const target = this.#target(to, "$f0");
    const a = this.#decimal(left, "$f0");
    const b = this.#decimal(right, "$f2");
    if (operator === "/" && (right.type !== "decimal" || right.value === 0)) {
      const fine = this.#newLabel();
      this.#loadInto("$f12", { type: "decimal", value: 0 });
      this.#write(`c.eq.d ${b}, $f12`);
      this.#write(`bc1f ${fine}`);
      this.#mark("divisionByZero", span);
      this.#write("teq $zero, $zero");
      this.#lines.push(`${fine}:`);
    }
    const names: Record<string, string> = { "+": "add.d", "-": "sub.d", "*": "mul.d", "/": "div.d" };
    this.#write(`${names[operator]} ${target}, ${a}, ${b}`);
    this.#finish(to, target);
  }

  #compare({ operator, to, left, right }: Step & { op: "compare" }): void {
    const target = this.#target(to, "$t8");
    if (shapeOf(left) === "decimal") {
      const isTrue = this.#compareDecimals(operator, left, right);
      const done = this.#newLabel();
      this.#write(`li ${target}, 1`);
      this.#write(`${isTrue ? "bc1t" : "bc1f"} ${done}`);
      this.#write(`move ${target}, $zero`);
      this.#lines.push(`${done}:`);
    } else if (operator === "==" || operator === "!=") {
      const a = this.#word(left, "$t8");
      const isZero = (right.type === "whole" && right.value === 0) || (right.type === "bool" && !right.value);
      if (!isZero) this.#write(`xor $t8, ${a}, ${this.#word(right, "$t9")}`);
      const difference = isZero ? a : "$t8";
      this.#write(operator === "==" ? `sltiu ${target}, ${difference}, 1` : `sltu ${target}, $zero, ${difference}`);
    } else {
      const isTrue = this.#less(operator, left, right, target);
      if (!isTrue) this.#write(`xori ${target}, ${target}, 1`);
    }
    this.#finish(to, target);
  }

  /**
   * MIPS can only ask if one number is less than another. The other questions
   * are the same with the sides swapped, or with the opposite answer. Returns
   * false if the answer is the opposite.
   */
  #less(operator: Comparison, left: Operand, right: Operand, target: string): boolean {
    const isSwapped = operator === ">" || operator === "<=";
    const [a, b] = isSwapped ? [right, left] : [left, right];
    if (b.type === "whole" && isSmall(b.value)) this.#write(`slti ${target}, ${this.#word(a, "$t8")}, ${b.value}`);
    else this.#write(`slt ${target}, ${this.#word(a, "$t8")}, ${this.#word(b, "$t9")}`);
    return operator === "<" || operator === ">";
  }

  /** Sets the flag of the floating point unit. Returns false if it holds the opposite answer. */
  #compareDecimals(operator: Comparison, left: Operand, right: Operand): boolean {
    const a = this.#decimal(left, "$f0");
    const b = this.#decimal(right, "$f2");
    if (operator === "==" || operator === "!=") this.#write(`c.eq.d ${a}, ${b}`);
    else if (operator === "<" || operator === ">") this.#write(`c.lt.d ${operator === "<" ? `${a}, ${b}` : `${b}, ${a}`}`);
    else this.#write(`c.le.d ${operator === "<=" ? `${a}, ${b}` : `${b}, ${a}`}`);
    return operator !== "!=";
  }

  #convert(to: Register, from: Operand): void {
    const shape = shapeOf(from);
    if (shape === "object") return this.#loadFrom(to, `${to.shape === "decimal" ? 8 : 4}(${this.#word(from, "$t8")})`);
    if (to.shape === "decimal") {
      const target = this.#target(to, "$f0");
      this.#write(`mtc1 ${this.#word(from, "$t8")}, ${target}`);
      this.#write(`cvt.d.w ${target}, ${target}`);
      return this.#finish(to, target);
    }
    if (shape === "bool") {
      const target = this.#target(to, "$t8");
      this.#write(`sll $t9, ${this.#word(from, "$t9")}, 3`);
      this.#write(`la $t8, ${this.#shared.data.bools()}`);
      this.#write(`addu ${target}, $t8, $t9`);
      return this.#finish(to, target);
    }
    this.#callRuntime(shape === "whole" ? "label_whole" : "label_decimal", [from], to, undefined);
  }

  #callRuntime(name: string, given: readonly Operand[], to: Register | undefined, span: Span | undefined): void {
    this.#shared.routines.add(name);
    this.#call(name, given, to, span && this.#shared.runtime.canFail(name) ? span : undefined);
  }

  #call(label: string, given: readonly Operand[], to: Register | undefined, failureSpan?: Span): void {
    placeArguments(given.map(shapeOf)).forEach((place, index) => {
      const value = given[index]!;
      if (typeof place === "string") return this.#loadInto(place, value);
      if (shapeOf(value) === "decimal") this.#write(`sdc1 ${this.#decimal(value, "$f0")}, ${place}($sp)`);
      else this.#write(`sw ${this.#word(value, "$t8")}, ${place}($sp)`);
    });
    this.#write(`jal ${label}`);
    // If the routine fails, the address it would return to tells which line it was.
    if (failureSpan) this.#mark(undefined, failureSpan);
    if (!to) return;
    const isDecimal = to.shape === "decimal";
    const target = this.#target(to, isDecimal ? "$f0" : "$v0");
    this.#move(target, isDecimal ? "$f0" : "$v0");
    this.#finish(to, target);
  }

  // ------------------------------------------------------------- operands

  /** The register that holds a value. One that is on the stack is loaded into `spare` first. */
  #word(operand: Operand, spare: string): string {
    if (isRegister(operand)) {
      const place = this.#placeOf(operand);
      if ("register" in place) return place.register;
    } else if (operand.type === "nothing" || (operand.type === "whole" && operand.value === 0) || (operand.type === "bool" && !operand.value)) {
      return "$zero";
    }
    this.#loadInto(spare, operand);
    return spare;
  }

  #decimal(operand: Operand, spare: string): string {
    if (isRegister(operand)) {
      const place = this.#placeOf(operand);
      if ("register" in place) return place.register;
    }
    this.#loadInto(spare, operand);
    return spare;
  }

  #loadInto(target: string, operand: Operand): void {
    const { data, labels } = this.#shared;
    switch (operand.type) {
      case "register": {
        const place = this.#placeOf(operand);
        if ("register" in place) this.#move(target, place.register);
        else this.#write(`${target.startsWith("$f") ? "ldc1" : "lw"} ${target}, ${this.#slotsStart + 8 * place.slot}($sp)`);
        return;
      }
      case "whole":
        return this.#write(operand.value === 0 ? `move ${target}, $zero` : `li ${target}, ${operand.value}`);
      case "bool":
        return this.#write(operand.value ? `li ${target}, 1` : `move ${target}, $zero`);
      case "decimal":
        if (Object.is(operand.value, 0)) {
          this.#write(`mtc1 $zero, ${target}`);
          this.#write(`mtc1 $zero, $f${Number(target.slice(2)) + 1}`);
          return;
        }
        return this.#write(`ldc1 ${target}, ${data.decimal(operand.value)}+8`);
      case "text":
        return this.#write(`la ${target}, ${data.text(operand.value)}`, comment(operand.value));
      case "object": {
        const { of } = operand;
        if (of.type === "bool") return this.#write(`la ${target}, ${data.bools()}${of.value ? "+8" : ""}`);
        return this.#write(`la ${target}, ${of.type === "whole" ? data.whole(of.value) : data.decimal(of.value)}`, String(of.value));
      }
      case "class":
      case "function":
        return this.#write(`la ${target}, ${labels.get(`${operand.type} ${operand.name}`)}`);
      case "nothing":
        return this.#write(`move ${target}, $zero`);
    }
  }

  #loadFrom(to: Register, address: string): void {
    const isDecimal = to.shape === "decimal";
    const target = this.#target(to, isDecimal ? "$f0" : "$t8");
    this.#write(`${isDecimal ? "ldc1" : "lw"} ${target}, ${address}`);
    this.#finish(to, target);
  }

  /** Where to put a result: its own register, or `spare` if it belongs on the stack. */
  #target(register: Register, spare: string): string {
    const place = this.#placeOf(register);
    return "register" in place ? place.register : spare;
  }

  /** Stores a result that belongs on the stack. */
  #finish(register: Register, from: string): void {
    const place = this.#placeOf(register);
    if ("register" in place) return;
    this.#write(`${register.shape === "decimal" ? "sdc1" : "sw"} ${from}, ${this.#slotsStart + 8 * place.slot}($sp)`);
  }

  #placeOf(register: Register): Place {
    return this.#allocation.places.get(register.id)!;
  }

  #move(to: string, from: string): void {
    if (to !== from) this.#write(`${to.startsWith("$f") ? "mov.d" : "move"} ${to}, ${from}`);
  }

  // --------------------------------------------------------------- output

  /** Remembers which line of the program the next instruction belongs to, in case it fails. */
  #mark(message: MessageId | undefined, span: Span): void {
    const { failures } = this.#shared;
    const label = `at_${failures.length + 1}`;
    failures.push({ label, message, span });
    this.#lines.push(`${label}:`);
  }

  #write(instruction: string, note?: string): void {
    this.#lines.push(note === undefined ? `    ${instruction}` : `    ${instruction.padEnd(31)} # ${inComment(note)}`);
  }

  #newLabel(): string {
    this.#localLabels += 1;
    return `${this.#label}__${this.#localLabels}`;
  }

  #blockLabel(block: Block): string {
    return `${this.#label}__${block.name}`;
  }
}

const OPPOSITES: Record<string, string> = {
  beq: "bne",
  bne: "beq",
  bltz: "bgez",
  bgez: "bltz",
  blez: "bgtz",
  bgtz: "blez",
  bc1t: "bc1f",
  bc1f: "bc1t",
};

/** Whether a number fits in the 16 bits that an instruction has for it. */
const isSmall = (value: number): boolean => value >= -32768 && value <= 32767;

const comment = (text: string): string => JSON.stringify(text.length > 30 ? `${text.slice(0, 30)}...` : text);

