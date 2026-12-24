import {
  isRegister,
  mapUses,
  nextBlocks,
  resultOf,
  shapeOf,
  usesOf,
  type Block,
  type Comparison,
  type Constant,
  type End,
  type IrFunction,
  type IrProgram,
  type Operand,
  type Register,
  type Step,
} from "./ir.ts";
import { liveAtEnd, stepBack } from "./liveness.ts";

/**
 * Makes a program shorter and faster without changing what it does.
 *
 * Each pass is simple and leaves work for the others: a known value turns a
 * branch into a jump, which leaves a block that is never reached, and removing
 * it can make more values known. So they repeat until nothing changes.
 */
export function optimize(program: IrProgram): IrProgram {
  for (const irFunction of program.functions) {
    let before: string;
    do {
      before = describe(irFunction);
      simplifyJumps(irFunction);
      spreadConstants(irFunction);
      joinCopies(irFunction);
      for (const block of irFunction.blocks) new BlockSimplifier(block).run();
      removeUnneeded(irFunction);
    } while (describe(irFunction) !== before);
  }
  return mergeFunctions(program);
}

/** Only removes what can never run. Needed even without optimizing. */
export function removeUnreachable(program: IrProgram): IrProgram {
  for (const irFunction of program.functions) irFunction.blocks = reachable(irFunction.blocks);
  return program;
}

/** Routines of the runtime that only work something out. Without a use for the result, they are not needed. */
const ONLY_CALCULATE = new Set([
  "to_decimal",
  "round_down",
  "is_class",
  "text_equal",
  "text_compare",
  "text_has",
  "text_letter",
  "join_text",
  "new_list",
  "new_dictionary",
  "start_text",
]);

const LARGEST = 2_147_483_647;
const SMALLEST = -2_147_483_648;

// ------------------------------------------------------------------- jumps

function reachable(blocks: readonly Block[]): Block[] {
  const found = new Set<Block>();
  const waiting = [blocks[0]!];
  for (let block = waiting.pop(); block; block = waiting.pop()) {
    if (found.has(block)) continue;
    found.add(block);
    waiting.push(...nextBlocks(block));
  }
  return blocks.filter((block) => found.has(block));
}

function simplifyJumps(irFunction: IrFunction): void {
  /** Where a jump really leads, if the block it goes to only jumps on. */
  const destination = (block: Block): Block => {
    const seen = new Set<Block>();
    let current = block;
    while (current.end.op === "jump" && current.steps.every(({ op }) => op === "line") && !seen.has(current)) {
      seen.add(current);
      current = current.end.to;
    }
    return current;
  };

  for (const block of irFunction.blocks) {
    const { end } = block;
    if (end.op === "jump") {
      block.end = { op: "jump", to: destination(end.to) };
    } else if (end.op === "branch") {
      const yes = destination(end.yes);
      const no = destination(end.no);
      const { condition } = end;
      if (condition.type === "bool") block.end = { op: "jump", to: condition.value ? yes : no };
      else block.end = yes === no ? { op: "jump", to: yes } : { op: "branch", condition, yes, no };
    }
  }
  irFunction.blocks = reachable(irFunction.blocks);

  // A block that can only be reached from one other can be added to it.
  const previous = new Map<Block, number>();
  for (const block of irFunction.blocks) for (const next of nextBlocks(block)) previous.set(next, (previous.get(next) ?? 0) + 1);
  const [first] = irFunction.blocks;
  const joined = new Set<Block>();
  for (const block of irFunction.blocks) {
    if (joined.has(block)) continue;
    while (block.end.op === "jump") {
      const next: Block = block.end.to;
      if (next === block || next === first || previous.get(next) !== 1) break;
      block.steps = [...block.steps, ...next.steps];
      block.end = next.end;
      joined.add(next);
    }
  }
  irFunction.blocks = irFunction.blocks.filter((block) => !joined.has(block));
}

// --------------------------------------------------------------- constants

/** Registers that only ever get one value, and that value is known, are replaced by it. */
function spreadConstants({ blocks, parameters }: IrFunction): void {
  const values = new Map<number, Operand | undefined>(parameters.map(({ id }) => [id, undefined]));
  for (const { steps } of blocks) {
    for (const step of steps) {
      const to = resultOf(step);
      if (to) values.set(to.id, step.op === "copy" && !values.has(to.id) && !isRegister(step.from) ? step.from : undefined);
    }
  }
  const replace = (operand: Operand) => (isRegister(operand) && values.get(operand.id)) || operand;
  for (const block of blocks) {
    block.steps = block.steps.map((step) => mapUses(step, replace));
    block.end = mapUses(block.end, replace);
  }
}

/**
 * Simplifies the steps of one block by remembering what each register holds.
 *
 * This is known as local value numbering. Every time a register gets a new
 * value it also gets a new version, so whatever was known about the old value
 * is not found any more.
 */
class BlockSimplifier {
  readonly #block: Block;
  readonly #versions = new Map<number, number>();
  /** Registers that hold the same as something else. */
  readonly #same = new Map<string, { readonly operand: Operand; readonly key: string }>();
  /** Results that have been worked out already, by what was done to get them. */
  readonly #results = new Map<string, { readonly operand: Operand; readonly key: string }>();
  readonly #definitions = new Map<string, Step>();
  /** Goes up whenever something in memory may have changed. */
  #memory = 0;

  constructor(block: Block) {
    this.#block = block;
  }

  run(): void {
    this.#block.steps = this.#block.steps.map((step) => this.#simplify(step));
    this.#block.end = this.#simplifyEnd(mapUses(this.#block.end, (operand) => this.#resolve(operand)));
  }

  #simplify(original: Step): Step {
    let step = foldStep(mapUses(original, (operand) => this.#resolve(operand)));
    const to = resultOf(step);
    const key = this.#resultKey(step);
    const known = key === undefined ? undefined : this.#valid(this.#results.get(key));
    if (to && known) step = { op: "copy", to, from: known };

    if (step.op === "storeGlobal") this.#results.set(`global ${step.name}`, this.#entry(step.value));
    if (step.op === "store" || step.op === "call" || (step.op === "runtime" && !ONLY_CALCULATE.has(step.name))) this.#memory += 1;
    if (!to) return step;

    // `x = x + 1` reads the old x, so everything about it was looked up above.
    const from = step.op === "copy" || step.op === "convert" ? this.#entry(step.from) : undefined;
    this.#versions.set(to.id, (this.#versions.get(to.id) ?? 0) + 1);
    const result = this.#entry(to);
    this.#definitions.set(result.key, step);
    if (step.op === "copy") {
      if (this.#valid(from)) this.#same.set(result.key, from!);
    } else if (key !== undefined) {
      this.#results.set(key, result);
    }
    // Turning a number into an object and back gives the same number.
    if (step.op === "convert" && from) this.#results.set(`convert ${shapeOf(step.from)} ${result.key}`, from);
    return step;
  }

  #simplifyEnd(end: End): End {
    if (end.op !== "branch" || !isRegister(end.condition)) return end;
    // Branching on `not x` is the same as branching on x the other way round.
    const definition = this.#definitions.get(this.#keyOf(end.condition));
    if (definition?.op !== "compare" || definition.operator !== "==" || definition.right.type !== "bool") return end;
    const { left, right } = definition;
    if (right.value || !isRegister(left) || !this.#isUnchangedSince(left, end.condition)) return end;
    return { op: "branch", condition: left, yes: end.no, no: end.yes };
  }

  #isUnchangedSince(register: Register, condition: Register): boolean {
    const steps = this.#block.steps;
    const index = steps.findLastIndex((step) => resultOf(step)?.id === condition.id);
    return steps.slice(index).every((step) => resultOf(step)?.id !== register.id);
  }

  /** Describes what a step works out, if doing it again would give the same. */
  #resultKey(step: Step): string | undefined {
    const operands = () => usesOf(step).map((operand) => this.#keyOf(operand)).join(" ");
    switch (step.op) {
      case "arithmetic":
        return `${step.to.shape} ${step.operator} ${operands()}`;
      case "compare":
        return `compare ${step.operator} ${operands()}`;
      case "convert":
        return `convert ${step.to.shape} ${operands()}`;
      case "load":
        return `load ${step.to.shape} ${step.offset} ${step.offset === 0 ? "" : this.#memory} ${operands()}`;
      case "loadGlobal":
        return `global ${step.name}`;
      case "runtime":
        return ["to_decimal", "round_down", "is_class"].includes(step.name) ? `${step.name} ${operands()}` : undefined;
      default:
        return undefined;
    }
  }

  #resolve(operand: Operand): Operand {
    if (!isRegister(operand)) return operand;
    return this.#valid(this.#same.get(this.#keyOf(operand))) ?? operand;
  }

  #valid(entry: { operand: Operand; key: string } | undefined): Operand | undefined {
    return entry && this.#keyOf(entry.operand) === entry.key ? entry.operand : undefined;
  }

  #entry(operand: Operand) {
    return { operand, key: this.#keyOf(operand) };
  }

  #keyOf(operand: Operand): string {
    return isRegister(operand) ? `r${operand.id}.${this.#versions.get(operand.id) ?? 0}` : keyOfConstant(operand);
  }
}

function keyOfConstant(constant: Constant): string {
  // JSON writes 0 and -0 the same, but they are different decimals.
  return Object.is("value" in constant && constant.value, -0) ? "-0" : JSON.stringify(constant);
}

/** Works out a step now, if everything it needs is known. */
function foldStep(step: Step): Step {
  const value = fold(step);
  return value === undefined ? step : { op: "copy", to: resultOf(step)!, from: value };
}

function fold(step: Step): Operand | undefined {
  if (step.op === "convert") return foldConversion(step.from, step.to.shape);
  if (step.op !== "arithmetic" && step.op !== "compare") return undefined;
  const { left, right, operator } = step;

  if (step.op === "compare") {
    if (left.type === "bool" && right.type === "bool") {
      return { type: "bool", value: (left.value === right.value) === (operator === "==") };
    }
    if (!isNumber(left) || !isNumber(right)) return undefined;
    return { type: "bool", value: compare(step.operator, left.value, right.value) };
  }

  const isWhole = step.to.shape === "whole";
  if (isNumber(left) && isNumber(right)) {
    const value = calculate(step.operator, left.value, right.value);
    // What would stop the program must still do so.
    if (!Number.isFinite(value) || (isWhole && (value > LARGEST || value < SMALLEST))) return undefined;
    return isWhole ? { type: "whole", value: value + 0 } : { type: "decimal", value };
  }
  if (!isWhole) return undefined;
  const isValue = (operand: Operand, value: number) => operand.type === "whole" && operand.value === value;
  if ((operator === "+" || operator === "-") && isValue(right, 0)) return left;
  if ((operator === "*" || operator === "//") && isValue(right, 1)) return left;
  if (operator === "+" && isValue(left, 0)) return right;
  return operator === "*" && isValue(left, 1) ? right : undefined;
}

type NumberConstant = Constant & { type: "whole" | "decimal" };
const isNumber = (operand: Operand): operand is NumberConstant => operand.type === "whole" || operand.type === "decimal";

function foldConversion(from: Operand, shape: string): Operand | undefined {
  if (from.type === "whole" && shape === "decimal") return { type: "decimal", value: from.value };
  if (shape === "object" && (from.type === "whole" || from.type === "decimal" || from.type === "bool")) {
    return { type: "object", of: from };
  }
  return from.type === "object" && from.of.type === shape ? from.of : undefined;
}

function calculate(operator: "+" | "-" | "*" | "/" | "//" | "%", a: number, b: number): number {
  switch (operator) {
    case "+":
      return a + b;
    case "-":
      return a - b;
    case "*":
      return a * b;
    case "/":
      return a / b;
    case "//":
      return Math.floor(a / b);
    case "%":
      return a - b * Math.floor(a / b);
  }
}

function compare(operator: Comparison, a: number, b: number): boolean {
  switch (operator) {
    case "==":
      return a === b;
    case "!=":
      return a !== b;
    case "<":
      return a < b;
    case "<=":
      return a <= b;
    case ">":
      return a > b;
    case ">=":
      return a >= b;
  }
}

// ----------------------------------------------------------- unneeded steps

/** `t = a + b` and `total = t` become `total = a + b`, if nothing else needs t. */
function joinCopies({ blocks }: IrFunction): void {
  const reads = new Map<number, number>();
  const writes = new Map<number, number>();
  const count = (counts: Map<number, number>, id: number) => counts.set(id, (counts.get(id) ?? 0) + 1);
  for (const { steps, end } of blocks) {
    for (const step of [...steps, end]) for (const operand of usesOf(step)) if (isRegister(operand)) count(reads, operand.id);
    for (const step of steps) if (resultOf(step)) count(writes, resultOf(step)!.id);
  }

  for (const block of blocks) {
    const steps: Step[] = [];
    for (const step of block.steps) {
      const previous = steps.at(-1);
      const made = previous && resultOf(previous);
      const isJoinable =
        step.op === "copy" && made && isRegister(step.from) && step.from.id === made.id && made.shape === step.to.shape;
      if (isJoinable && reads.get(made.id) === 1 && writes.get(made.id) === 1) {
        steps[steps.length - 1] = { ...previous, to: step.to } as Step;
      } else {
        steps.push(step);
      }
    }
    block.steps = steps;
  }
}

function removeUnneeded(irFunction: IrFunction): void {
  const needed = liveAtEnd(irFunction.blocks);
  for (const block of irFunction.blocks) {
    const live = new Map(needed.get(block));
    stepBack(block.end, live);
    const kept: Step[] = [];
    for (const step of block.steps.toReversed()) {
      const to = resultOf(step);
      const isUnused = to !== undefined && !live.has(to.id);
      const isSelfCopy = step.op === "copy" && isRegister(step.from) && step.from.id === step.to.id;
      if (isSelfCopy || (isUnused && canRemove(step))) continue;
      const isCall = step.op === "call" || step.op === "runtime";
      const result = isUnused && isCall ? { ...step, to: undefined } : step;
      stepBack(result, live);
      kept.push(result);
    }
    // Of several line marks in a row, only the last one says something.
    block.steps = kept.toReversed().filter((step, index, all) => step.op !== "line" || all[index + 1]?.op !== "line");
  }
}

/** Whether a step does nothing but work out its result. */
function canRemove(step: Step): boolean {
  switch (step.op) {
    case "copy":
    case "compare":
    case "convert":
    case "load":
    case "item":
    case "loadGlobal":
      return true;
    case "arithmetic":
      // The others can stop the program, and must still do that.
      return step.to.shape === "decimal" && step.operator !== "/";
    case "runtime":
      return ONLY_CALCULATE.has(step.name);
    default:
      return false;
  }
}

// --------------------------------------------------------------- functions

/**
 * Different uses of a function often become the same steps, for example when it
 * is called with two different lists. Then one version is enough.
 */
function mergeFunctions(program: IrProgram): IrProgram {
  let { functions, classes } = program;
  while (true) {
    const byContent = new Map<string, string>();
    const replaced = new Map<string, string>();
    for (const irFunction of functions.slice(1)) {
      const content = describe(irFunction);
      const same = byContent.get(content);
      if (same === undefined) byContent.set(content, irFunction.name);
      else replaced.set(irFunction.name, same);
    }
    if (replaced.size === 0) break;

    const rename = (name: string) => replaced.get(name) ?? name;
    functions = functions.filter(({ name }) => !replaced.has(name));
    for (const block of functions.flatMap(({ blocks }) => blocks)) {
      block.steps = block.steps.map((step) => {
        if (step.op === "call") return { ...step, name: rename(step.name) };
        return mapUses(step, (operand) => (operand.type === "function" ? { ...operand, name: rename(operand.name) } : operand));
      });
    }
    classes = classes.map((info) => ({ ...info, textMethod: info.textMethod && rename(info.textMethod) }));
  }
  return { ...program, functions, classes };
}

/** Everything about a function except its name, with registers and blocks numbered in order. */
function describe({ parameters, blocks }: IrFunction): string {
  const numbers = new Map<number, number>();
  const numberOf = ({ id, shape }: Register) => {
    if (!numbers.has(id)) numbers.set(id, numbers.size);
    return `${shape}${numbers.get(id)}`;
  };
  const indexes = new Map(blocks.map((block, index) => [block, index]));
  return JSON.stringify([parameters.map(numberOf), blocks.map(({ steps, end }) => [steps, end])], (_, value) => {
    if (value?.type === "register") return numberOf(value);
    if (Object.is(value, -0)) return "-0";
    return indexes.get(value) ?? value;
  });
}
