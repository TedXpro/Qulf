import type { Span } from "../diagnostics/source.ts";

/**
 * The intermediate representation: a program as lists of very small steps.
 *
 * Each step does one thing, such as adding two numbers. There are no nested
 * expressions any more, and `if`, `while` and `for` have become jumps between
 * blocks. This is close to what a processor does, but without its limits: there
 * are as many registers as needed.
 */
export interface IrProgram {
  /** The first one is the main program. */
  readonly functions: readonly IrFunction[];
  readonly classes: readonly IrClass[];
  /** Variables of the main program that functions use too. */
  readonly globals: readonly { readonly name: string; readonly shape: Shape }[];
}

export interface IrFunction {
  readonly name: string;
  readonly parameters: readonly Register[];
  /** The first block is where the function begins. */
  blocks: Block[];
  /** Where the function is written, for the message about calling itself too often. */
  readonly span: Span | undefined;
}

export interface IrClass {
  readonly name: string;
  readonly parent: string | undefined;
  readonly fields: readonly string[];
  /** The function that turns an object into text, if the class has its own. */
  readonly textMethod: string | undefined;
}

/** Steps that always run from the first to the last. Only the end can jump. */
export interface Block {
  readonly name: string;
  /** How many loops this block is inside of. Those steps matter most for speed. */
  readonly depth: number;
  steps: Step[];
  end: End;
}

/**
 * How a value is held.
 *
 * When the compiler knows that something is always a Whole, it holds just the
 * number, and arithmetic is a single instruction. Everything else is held as
 * the address of an object in memory, whose first word says what kind it is.
 */
export type Shape = "whole" | "decimal" | "bool" | "object";

export interface Register {
  readonly type: "register";
  readonly id: number;
  readonly shape: Shape;
  /** The variable it holds, if it is one. */
  readonly name: string | undefined;
}

export type Constant =
  | { readonly type: "whole"; readonly value: number }
  | { readonly type: "decimal"; readonly value: number }
  | { readonly type: "bool"; readonly value: boolean }
  | { readonly type: "text"; readonly value: string }
  /** A number or bool as an object in memory. */
  | { readonly type: "object"; readonly of: Constant & { type: "whole" | "decimal" | "bool" } }
  | { readonly type: "class"; readonly name: string }
  | { readonly type: "function"; readonly name: string }
  /** Where a value is needed, but none exists. It is never looked at. */
  | { readonly type: "nothing" };

export type Operand = Register | Constant;

export type Comparison = "==" | "!=" | "<" | "<=" | ">" | ">=";

export type Step =
  | { readonly op: "copy"; readonly to: Register; readonly from: Operand }
  | {
      /** On whole numbers or on decimals, depending on the shape of `to`. */
      readonly op: "arithmetic";
      readonly operator: "+" | "-" | "*" | "/" | "//" | "%";
      readonly to: Register;
      readonly left: Operand;
      readonly right: Operand;
      readonly span: Span;
    }
  | {
      readonly op: "compare";
      readonly operator: Comparison;
      readonly to: Register;
      readonly left: Operand;
      readonly right: Operand;
    }
  /** Changes how a value is held, such as from a whole number to an object. */
  | { readonly op: "convert"; readonly to: Register; readonly from: Operand }
  | { readonly op: "load"; readonly to: Register; readonly object: Operand; readonly offset: number }
  | { readonly op: "store"; readonly object: Operand; readonly offset: number; readonly value: Operand }
  /** Reads an item of a list, at a position that is certain to exist. */
  | { readonly op: "item"; readonly to: Register; readonly list: Operand; readonly index: Operand }
  | { readonly op: "loadGlobal"; readonly to: Register; readonly name: string }
  | { readonly op: "storeGlobal"; readonly name: string; readonly value: Operand }
  | {
      readonly op: "call";
      readonly to: Register | undefined;
      readonly name: string;
      readonly arguments: readonly Operand[];
    }
  /** Calls a routine of the runtime, which is written in assembly. */
  | {
      readonly op: "runtime";
      readonly to: Register | undefined;
      readonly name: string;
      readonly arguments: readonly Operand[];
      readonly span: Span;
    }
  /** The steps after this belong to another line of the program. Does nothing. */
  | { readonly op: "line"; readonly span: Span };

export type End =
  | { readonly op: "jump"; readonly to: Block }
  | { readonly op: "branch"; readonly condition: Operand; readonly yes: Block; readonly no: Block }
  | { readonly op: "return"; readonly value: Operand | undefined }
  /** The program can never get here. */
  | { readonly op: "never" };

/**
 * Where things are inside the objects in memory, in bytes. The runtime uses the
 * same layout; it is drawn in src/runtime/README.md.
 */
export const LAYOUT = {
  kind: 0,
  /** The number of items or letters, for lists, dictionaries and texts. */
  length: 4,
  bytes: 8,
  /** Fields and cells start here, one word or one double each. */
  firstField: 4,
  firstCell: 8,
} as const;

/** The number that says what kind an object is. For classes, it is the address of the class. */
export const KIND_NUMBERS = { Whole: 1, Decimal: 2, Text: 3, Bool: 4, List: 5, Dictionary: 6 } as const;

export const isRegister = (operand: Operand): operand is Register => operand.type === "register";

export function shapeOf(operand: Operand): Shape {
  if (operand.type === "register") return operand.shape;
  return operand.type === "whole" || operand.type === "decimal" || operand.type === "bool" ? operand.type : "object";
}

/** The registers that a step reads. */
export function usesOf(step: Step | End): readonly Operand[] {
  switch (step.op) {
    case "copy":
    case "convert":
      return [step.from];
    case "arithmetic":
    case "compare":
      return [step.left, step.right];
    case "load":
      return [step.object];
    case "store":
      return [step.object, step.value];
    case "item":
      return [step.list, step.index];
    case "storeGlobal":
      return [step.value];
    case "call":
    case "runtime":
      return step.arguments;
    case "branch":
      return [step.condition];
    case "return":
      return step.value ? [step.value] : [];
    default:
      return [];
  }
}

/** The register that a step gives a value, if any. */
export const resultOf = (step: Step): Register | undefined => ("to" in step ? step.to : undefined);

/** The same step, with every operand it reads replaced. */
export function mapUses<T extends Step | End>(step: T, change: (operand: Operand) => Operand): T;
export function mapUses(step: Step | End, change: (operand: Operand) => Operand): Step | End {
  switch (step.op) {
    case "copy":
    case "convert":
      return { ...step, from: change(step.from) };
    case "arithmetic":
    case "compare":
      return { ...step, left: change(step.left), right: change(step.right) };
    case "load":
      return { ...step, object: change(step.object) };
    case "store":
      return { ...step, object: change(step.object), value: change(step.value) };
    case "item":
      return { ...step, list: change(step.list), index: change(step.index) };
    case "storeGlobal":
      return { ...step, value: change(step.value) };
    case "call":
    case "runtime":
      return { ...step, arguments: step.arguments.map(change) };
    case "branch":
      return { ...step, condition: change(step.condition) };
    case "return":
      return step.value ? { ...step, value: change(step.value) } : step;
    default:
      return step;
  }
}

/** The blocks that can come after this one. */
export function nextBlocks({ end }: Block): readonly Block[] {
  if (end.op === "jump") return [end.to];
  return end.op === "branch" ? [end.yes, end.no] : [];
}
