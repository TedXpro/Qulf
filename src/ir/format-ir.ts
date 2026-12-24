import type { SourceFile } from "../diagnostics/source.ts";
import { shapeOf, type Block, type End, type IrFunction, type IrProgram, type Operand, type Register, type Step } from "./ir.ts";

/** Writes the steps of a program so that people can read them. */
export function formatIr({ functions }: IrProgram, source: SourceFile): string {
  return functions.map((irFunction) => formatFunction(irFunction, source)).join("\n\n");
}

function formatFunction({ name, parameters, blocks }: IrFunction, source: SourceFile): string {
  const names = new RegisterNames();
  const given = parameters.map((parameter) => `${names.of(parameter)}: ${parameter.shape}`);
  const lines = [`${name}(${given.join(", ")}):`];
  blocks.forEach((block, index) => {
    if (index > 0) lines.push(`  ${block.name}:`);
    for (const step of block.steps) lines.push(`    ${formatStep(step, names, source)}`);
    const end = formatEnd(block.end, blocks[index + 1], names);
    if (end !== "") lines.push(`    ${end}`);
  });
  return lines.join("\n");
}

/** Variables keep their name, and everything else becomes t1, t2, and so on. */
class RegisterNames {
  readonly #names = new Map<number, string>();
  readonly #taken = new Set<string>();
  #unnamed = 0;

  of({ id, name }: Register): string {
    let known = this.#names.get(id);
    if (known === undefined) {
      if (name === undefined) known = `t${++this.#unnamed}`;
      else for (let count = 1; known === undefined || this.#taken.has(known); count++) known = count === 1 ? name : `${name}.${count}`;
      this.#names.set(id, known);
      this.#taken.add(known);
    }
    return known;
  }
}

function formatStep(step: Step, names: RegisterNames, source: SourceFile): string {
  const show = (operand: Operand) => formatOperand(operand, names);
  switch (step.op) {
    case "line": {
      const number = source.lineAt(step.span.start);
      return `# ${number}: ${source.line(number).text.trim()}`;
    }
    case "copy":
      return `${show(step.to)} = ${show(step.from)}`;
    case "arithmetic":
    case "compare":
      return `${show(step.to)} = ${show(step.left)} ${step.operator} ${show(step.right)}`;
    case "convert":
      return `${show(step.to)} = ${step.to.shape} from ${shapeOf(step.from)} ${show(step.from)}`;
    case "load":
      return `${show(step.to)} = memory[${show(step.object)} + ${step.offset}]`;
    case "store":
      return `memory[${show(step.object)} + ${step.offset}] = ${show(step.value)}`;
    case "item":
      return `${show(step.to)} = item ${show(step.index)} of ${show(step.list)}`;
    case "loadGlobal":
      return `${show(step.to)} = global ${step.name}`;
    case "storeGlobal":
      return `global ${step.name} = ${show(step.value)}`;
    case "call":
    case "runtime": {
      const call = `${step.op === "call" ? "call " : ""}${step.name}(${step.arguments.map(show).join(", ")})`;
      return step.to ? `${show(step.to)} = ${call}` : call;
    }
  }
}

function formatEnd(end: End, next: Block | undefined, names: RegisterNames): string {
  switch (end.op) {
    case "jump":
      return end.to === next ? "" : `go to ${end.to.name}`;
    case "branch":
      return `if ${formatOperand(end.condition, names)} go to ${end.yes.name}, else ${end.no.name}`;
    case "return":
      return end.value ? `return ${formatOperand(end.value, names)}` : "return";
    case "never":
      return "never gets here";
  }
}

function formatOperand(operand: Operand, names: RegisterNames): string {
  switch (operand.type) {
    case "register":
      return names.of(operand);
    case "object":
      return `object ${operand.of.value}`;
    case "text":
      return JSON.stringify(operand.value);
    case "decimal":
      return Number.isInteger(operand.value) ? operand.value.toFixed(1) : String(operand.value);
    case "class":
    case "function":
      return `${operand.type} ${operand.name}`;
    case "nothing":
      return "nothing";
    default:
      return String(operand.value);
  }
}
