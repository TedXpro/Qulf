import type { SourceFile, Span } from "../diagnostics/source.ts";
import {
  childrenOf,
  expressionsOf,
  walkStatements,
  type ArithmeticOperator,
  type AssignStatement,
  type CallExpression,
  type ComparisonExpression,
  type Expression,
  type ForStatement,
  type MemberExpression,
  type Statement,
  type TogetherStatement,
} from "../parser/ast.ts";
import { isA } from "../semantics/analyser.ts";
import type { Instance } from "../semantics/analysis.ts";
import type { CheckedProgram } from "../semantics/check.ts";
import {
  KIND_TESTS,
  TEXT,
  WHOLE,
  filter,
  isPlace,
  reachablePlaces,
  without,
  type Place,
  type Possibility,
  type Type,
} from "../semantics/kinds.ts";
import { lookUp, type Surroundings } from "../semantics/scope.ts";
import {
  KIND_NUMBERS,
  LAYOUT,
  shapeOf,
  type Block,
  type Comparison,
  type Constant,
  type End,
  type IrFunction,
  type IrProgram,
  type Operand,
  type Register,
  type Shape,
  type Step,
} from "./ir.ts";

/** Phase 4: turns the syntax tree into small steps. */
export function buildIr(checked: CheckedProgram, source: SourceFile): IrProgram {
  const names = nameInstances(checked.instances);
  const functions: IrFunction[] = [];
  const context: Context = { checked, source, names, functions };
  for (const instance of checked.instances) new FunctionBuilder(context, instance, names.get(instance)!).build();

  const main = names.get(checked.main);
  functions.sort((a, b) => Number(b.name === main) - Number(a.name === main));
  return {
    functions,
    classes: [...checked.scope.classes.values()].map((info) => {
      const textMethod = checked.textMethods.get(info);
      return {
        name: info.name,
        parent: info.parent?.name,
        fields: info.fields.map(({ name }) => name.name),
        textMethod: textMethod && names.get(textMethod),
      };
    }),
    globals: [...checked.scope.globals].map((name) => ({
      name,
      shape: shapeFor(checked.main.facts.variables.get(name) ?? TEXT),
    })),
  };
}

interface Context {
  readonly checked: CheckedProgram;
  readonly source: SourceFile;
  readonly names: ReadonlyMap<Instance, string>;
  readonly functions: IrFunction[];
}

/** Gives every way a function is used a name of its own: `add`, `add 2`, `add 3`. */
function nameInstances(instances: readonly Instance[]): Map<Instance, string> {
  const names = new Map<Instance, string>();
  const counts = new Map<string, number>();
  for (const instance of instances) {
    const { name, info, creates } = instance;
    const base = creates ? `new ${name}` : info?.owner ? `${info.owner.name}.${name}` : name;
    const count = (counts.get(base) ?? 0) + 1;
    counts.set(base, count);
    names.set(instance, count === 1 ? base : `${base} ${count}`);
  }
  return names;
}

/** The best way to hold a value of this type. */
export function shapeFor(type: Type): Shape {
  if (isExactly(type, "Whole")) return "whole";
  if (isExactly(type, "Decimal")) return "decimal";
  return isExactly(type, "Bool") ? "bool" : "object";
}

const isExactly = (type: Type, kind: Possibility): boolean => type.size === 1 && type.has(kind);
const isAll = (type: Type, kind: Place["kind"]): boolean => [...type].every((p) => isPlace(p) && p.kind === kind);
const isMixedNumber = (type: Type): boolean => type.has("Whole") && type.has("Decimal");

const NOTHING_VALUE: Constant = { type: "nothing" };
const SCREEN: Constant = { type: "whole", value: 0 };
const whole = (value: number): Constant => ({ type: "whole", value });

/** What functions give back. Undefined if there is nothing to give back. */
function resultShape(instance: Instance): Shape | undefined {
  const something = without(instance.result, "Nothing");
  if (something.size === 0) return undefined;
  return shapeFor(instance.result);
}

/** A cell is where a line of `together` finds a variable, and leaves it for the others. */
interface Cell {
  readonly name: string;
  readonly offset: number;
  readonly hasValue: boolean;
}

class FunctionBuilder {
  readonly #context: Context;
  readonly #instance: Instance;
  readonly #name: string;
  readonly #where: Surroundings;

  readonly #blocks: Block[] = [];
  readonly #blockNames = new Map<string, number>();
  #current: Block;
  #depth = 0;
  #registers = 0;
  readonly #variables = new Map<string, Register>();
  /** The object that a method belongs to. */
  #this: Register | undefined;
  readonly #loops: { readonly afterBreak: Block; readonly afterContinue: Block }[] = [];

  constructor(context: Context, instance: Instance, name: string) {
    this.#context = context;
    this.#instance = instance;
    this.#name = name;
    this.#where = instance === context.checked.main ? "main" : (instance.info ?? "class");
    this.#current = this.#newBlock("start");
    this.#begin(this.#current);
  }

  build(): void {
    const { creates } = this.#instance;
    if (creates) this.#buildCreation(creates);
    else this.#buildBody();
  }

  #finish(parameters: readonly Register[], span: Span | undefined): void {
    this.#context.functions.push({ name: this.#name, parameters, blocks: this.#blocks, span });
  }

  #buildBody(): void {
    const { info, parameters } = this.#instance;
    const types = [...parameters];
    const registers: Register[] = [];
    if (info?.owner) {
      types.shift();
      registers.push((this.#this = this.#newRegister("object", "this")));
    }
    info?.node.parameters.forEach(({ name }, index) => {
      // A parameter can be given a value of another kind later on.
      const variable = this.#variable(name)!;
      const shape = shapeFor(types[index]!);
      const register = shape === variable.shape ? variable : this.#newRegister(shape, name);
      registers.push(register);
      if (register !== variable) this.#emit({ op: "copy", to: variable, from: this.#as(register, variable.shape) });
    });

    this.#block(info?.node.body ?? this.#context.checked.program.body);
    const shape = resultShape(this.#instance);
    this.#end({ op: "return", value: shape && this.#as(NOTHING_VALUE, shape) });
    this.#finish(registers, info?.node.name.span);
  }

  /** The function that creates an object: the fields are its parameters. */
  #buildCreation(place: Place): void {
    const { name, fields, node } = place.class!;
    const registers: Register[] = [];
    const values = fields.map((field) => {
      if (field.value) return this.#as(this.#value(field.value), "object");
      const type = this.#instance.parameters[registers.length]!;
      const register = this.#newRegister(shapeFor(type), field.name.name);
      registers.push(register);
      return this.#as(register, "object");
    });
    const { span } = node.name;
    const object = this.#runtime("new_object", "object", [{ type: "class", name }, whole(fields.length)], span);
    values.forEach((value, index) => {
      this.#emit({ op: "store", object, offset: LAYOUT.firstField + 4 * index, value });
    });
    this.#end({ op: "return", value: object });
    this.#finish(registers, span);
  }

  // ---------------------------------------------------------- statements

  #block(body: readonly Statement[]): void {
    for (const statement of body) {
      if (!this.#facts.reached.has(statement)) return;
      this.#emit({ op: "line", span: statement.span });
      this.#statement(statement);
    }
  }

  #statement(statement: Statement): void {
    switch (statement.type) {
      case "assign":
        return this.#assign(statement);
      case "expression":
        this.#value(statement.value);
        return;
      case "return": {
        const value = statement.value && this.#value(statement.value);
        const shape = resultShape(this.#instance);
        this.#end({ op: "return", value: shape && this.#as(value ?? NOTHING_VALUE, shape) });
        return;
      }
      case "break":
        return this.#jump(this.#loops.at(-1)!.afterBreak);
      case "continue":
        return this.#jump(this.#loops.at(-1)!.afterContinue);
      case "if": {
        const then = this.#newBlock("then");
        const otherwise = this.#newBlock("else");
        const after = this.#newBlock("after");
        this.#branchOn(statement.condition, then, otherwise);
        this.#begin(then);
        this.#block(statement.then);
        this.#jump(after);
        this.#begin(otherwise);
        this.#block(statement.otherwise);
        this.#jump(after);
        this.#begin(after);
        return;
      }
      case "while": {
        const after = this.#newBlock("after");
        this.#depth += 1;
        const check = this.#newBlock("while");
        const body = this.#newBlock("body");
        this.#jump(check);
        this.#begin(check);
        this.#branchOn(statement.condition, body, after);
        this.#begin(body);
        this.#loopBody(statement.body, after, check);
        this.#jump(check);
        this.#depth -= 1;
        this.#begin(after);
        return;
      }
      case "repeat": {
        const count = this.#roundDown(statement.count);
        const left = this.#newRegister("whole", "left");
        this.#emit({ op: "copy", to: left, from: count });
        const after = this.#newBlock("after");
        this.#depth += 1;
        const body = this.#newBlock("repeat");
        const next = this.#newBlock("next");
        this.#branchIf(">", left, whole(0), body, after);
        this.#begin(body);
        this.#loopBody(statement.body, after, next);
        this.#jump(next);
        this.#begin(next);
        this.#count(left, whole(-1), statement.span);
        this.#branchIf(">", left, whole(0), body, after);
        this.#depth -= 1;
        this.#begin(after);
        return;
      }
      case "for":
        return statement.end ? this.#forRange(statement, statement.end) : this.#forEach(statement);
      case "together":
        return this.#together(statement);
      case "pass":
        return;
    }
  }

  #loopBody(body: readonly Statement[], afterBreak: Block, afterContinue: Block): void {
    this.#loops.push({ afterBreak, afterContinue });
    this.#block(body);
    this.#loops.pop();
  }

  #forRange({ names, source, body, span }: ForStatement, endSource: Expression): void {
    const type = this.#typeOf(source);
    const isWhole = isExactly(type, "Whole");
    const start = this.#value(source);
    const end = isWhole ? this.#roundDown(endSource) : this.#asDecimal(this.#value(endSource), this.#typeOf(endSource));
    // The end stays the same, even if the loop changes the variable it came from.
    const last = this.#newRegister(isWhole ? "whole" : "decimal", "last");
    this.#emit({ op: "copy", to: last, from: end });

    const current = this.#newRegister(shapeFor(type), "current");
    this.#emit({ op: "copy", to: current, from: this.#as(start, current.shape) });
    const comparable = () => (isWhole ? current : this.#asDecimal(current, type));

    const after = this.#newBlock("after");
    this.#depth += 1;
    const loop = this.#newBlock("for");
    const next = this.#newBlock("next");
    const step = this.#newBlock("step");
    this.#branchIf("<=", comparable(), last, loop, after);
    this.#begin(loop);
    this.#storeName(names[0]!.name, current);
    this.#loopBody(body, after, next);
    this.#jump(next);

    // Compare before counting, so that a range can end at the largest number.
    this.#begin(next);
    if (isWhole) {
      this.#branchIf("<", current, last, step, after);
    } else {
      const following = this.#arithmetic("+", comparable(), new Set(["Decimal"]), whole(1), WHOLE, span);
      this.#branchIf("<=", following, last, step, after);
    }
    this.#begin(step);
    if (isWhole) this.#count(current, whole(1), span);
    else this.#emit({ op: "copy", to: current, from: this.#as(this.#arithmetic("+", current, type, whole(1), WHOLE, span), current.shape) });
    this.#jump(loop);
    this.#depth -= 1;
    this.#begin(after);
  }

  #forEach({ names, source, body, span }: ForStatement): void {
    const type = this.#typeOf(source);
    let from = this.#value(source);
    // If there is never anything to go through, the body was never looked at.
    if (body[0] === undefined || !this.#facts.reached.has(body[0])) return;

    const isDictionary = isAll(type, "Dictionary");
    const isText = isExactly(type, "Text");
    if (!isDictionary && !isText && !isAll(type, "List")) from = this.#runtime("items_of", "object", [from], span);

    const items = this.#newRegister("object", isDictionary ? "dictionary" : isText ? "text" : "list");
    const index = this.#newRegister("whole", "index");
    this.#emit({ op: "copy", to: items, from });
    this.#emit({ op: "copy", to: index, from: whole(0) });

    const after = this.#newBlock("after");
    this.#depth += 1;
    const check = this.#newBlock("for");
    const loop = this.#newBlock("body");
    const next = isText ? check : this.#newBlock("next");
    this.#jump(check);
    this.#begin(check);
    if (isDictionary) {
      const position = this.#runtime("dictionary_next", "whole", [items, index], span)!;
      this.#emit({ op: "copy", to: index, from: position });
      this.#branchIf(">=", index, whole(0), loop, after);
    } else {
      const end = this.#load(items, isText ? LAYOUT.bytes : LAYOUT.length, "whole");
      this.#branchIf("<", index, end, loop, after);
    }

    this.#begin(loop);
    if (isDictionary) {
      this.#storeName(names[0]!.name, this.#runtime("dictionary_key", "object", [items, index], span));
      if (names[1]) this.#storeName(names[1].name, this.#runtime("dictionary_value", "object", [items, index], span));
    } else if (isText) {
      const letter = this.#runtime("text_letter", "object", [items, index], span);
      this.#storeName(names[0]!.name, letter);
      this.#count(index, this.#load(letter, LAYOUT.bytes, "whole"), span);
    } else {
      const item = this.#newRegister("object");
      this.#emit({ op: "item", to: item, list: items, index });
      this.#storeName(names[0]!.name, item);
    }
    this.#loopBody(body, after, next);
    this.#jump(next);
    if (next !== check) {
      this.#begin(next);
      this.#count(index, whole(1), span);
      this.#jump(check);
    }
    this.#depth -= 1;
    this.#begin(after);
  }

  #assign(statement: AssignStatement): void {
    const { target, operator, span } = statement;
    const type = this.#facts.types.get(statement);

    if (target.type === "name") {
      const before = operator && this.#value(target);
      let value = this.#value(statement.value);
      if (operator) value = this.#arithmetic(operator, before!, this.#typeOf(target), value, this.#typeOf(statement.value), span);
      if (type) this.#storeName(target.name, value);
      return;
    }

    // With +=, the list and the position are worked out only once.
    const isMember = target.type === "member";
    const readPlace = () => ({ object: this.#value(target.object), index: isMember ? undefined : this.#value(target.index) });
    let place = operator && readPlace();
    const before = place && (isMember ? this.#readField(target, place.object) : this.#readItem(target, place.object, place.index!));
    let value = this.#value(statement.value);
    if (operator) value = this.#arithmetic(operator, before!, this.#typeOf(target), value, this.#typeOf(statement.value), span);
    if (!type) return;
    place ??= readPlace();

    if (isMember) {
      this.#storeField(place.object, this.#typeOf(target.object), target.member.name, value);
      return;
    }
    const objectType = this.#typeOf(target.object);
    const { object, index } = place;
    const labelled = this.#as(value, "object");
    if (isAll(objectType, "List")) this.#runtime("list_set", undefined, [object, this.#as(index!, "whole"), labelled], target.span);
    else {
      const name = isAll(objectType, "Dictionary") ? "dictionary_set" : "set_item";
      this.#runtime(name, undefined, [object, this.#as(index!, "object"), labelled], target.span);
    }
  }

  #storeName(name: string, value: Operand): void {
    if (this.#lookUp(name)?.type === "field") {
      this.#storeField(this.#this!, this.#instance.parameters[0]!, name, value);
    } else if (this.#isGlobal(name)) {
      const type = this.#context.checked.main.facts.variables.get(name)!;
      this.#emit({ op: "storeGlobal", name, value: this.#as(value, shapeFor(type)) });
    } else {
      const variable = this.#variable(name)!;
      this.#emit({ op: "copy", to: variable, from: this.#as(value, variable.shape) });
    }
  }

  #storeField(object: Operand, type: Type, name: string, value: Operand): void {
    // All classes an object can have here share a parent only sometimes, so
    // the same field can be at different positions.
    this.#byOffset(object, type, name, (offset) => {
      this.#emit({ op: "store", object, offset, value: this.#as(value, "object") });
    });
  }

  /** Runs `use` with the position of a field, for each position it can have. */
  #byOffset(object: Operand, type: Type, name: string, use: (offset: number) => void): void {
    const classes = new Map<number, string[]>();
    for (const place of type) {
      if (!isPlace(place) || !place.class) continue;
      const offset = LAYOUT.firstField + 4 * place.class.fields.findIndex((field) => field.name.name === name);
      const known = classes.get(offset) ?? [];
      if (!known.includes(place.class.name)) known.push(place.class.name);
      classes.set(offset, known);
    }
    this.#choose(object, [...classes].map(([offset, names]) => ({ classes: names, run: () => use(offset) })));
  }

  /** Runs the case that fits the class or kind of an object. */
  #choose(object: Operand, cases: readonly { classes: readonly (string | number)[]; run: () => void }[]): void {
    const last = cases.at(-1);
    if (cases.length <= 1) return last?.run();
    const kind = this.#load(object, LAYOUT.kind, "whole");
    const after = this.#newBlock("after");
    for (const option of cases.slice(0, -1)) {
      const match = this.#newBlock("case");
      for (const name of option.classes) {
        const other = this.#newBlock("other");
        const wanted: Constant = typeof name === "number" ? whole(name) : { type: "class", name };
        this.#branchIf("==", kind, wanted, match, other);
        this.#begin(other);
      }
      const next = this.#current;
      this.#begin(match);
      option.run();
      this.#jump(after);
      this.#current = next;
    }
    last!.run();
    this.#jump(after);
    this.#begin(after);
  }

  // ------------------------------------------------------------ together

  /**
   * Each line becomes a function of its own, so that it can run on its own
   * stack. Variables travel in cells: the lines find them there, and leave
   * what they changed. No line changes what another uses, so none has to wait.
   */
  #together(statement: TogetherStatement): void {
    const { body, span } = statement;
    if (body.length === 1) return this.#block(body);

    const before = this.#facts.beforeTogether.get(statement)!;
    const cells = new Map<string, Cell>();
    const lines = body.map((line) => {
      const { read, written } = this.#variablesIn(line);
      for (const name of new Set([...read, ...written])) {
        if (cells.has(name)) continue;
        const hasValue = without(before.get(name) ?? new Set(), "Unset").size > 0;
        cells.set(name, { name, offset: LAYOUT.firstCell + 8 * cells.size, hasValue });
      }
      return { line, written, own: [...cells.values()].filter(({ name }) => read.has(name) || written.has(name)) };
    });
    const thisOffset = LAYOUT.firstCell + 8 * cells.size;
    const count = cells.size + (this.#this ? 1 : 0);

    const memory = count === 0 ? NOTHING_VALUE : this.#runtime("new_cells", "object", [whole(count)], span);
    for (const { name, offset, hasValue } of cells.values()) {
      if (hasValue) this.#emit({ op: "store", object: memory, offset, value: this.#variable(name)! });
    }
    if (this.#this) this.#emit({ op: "store", object: memory, offset: thisOffset, value: this.#this });

    for (const { line, written, own } of lines) {
      const name = `${this.#name}, line ${this.#context.source.lineAt(line.span.start)}`;
      const builder = new FunctionBuilder(this.#context, this.#instance, name);
      builder.#buildStrand(line, own, written, this.#this && thisOffset);
      this.#runtime("start_strand", undefined, [{ type: "function", name }, memory], span);
    }
    this.#runtime("finish_strands", undefined, [], span);

    for (const name of new Set(lines.flatMap(({ written }) => [...written]))) {
      const variable = this.#variable(name)!;
      this.#emit({ op: "load", to: variable, object: memory, offset: cells.get(name)!.offset });
    }
  }

  #buildStrand(line: Statement, cells: readonly Cell[], written: ReadonlySet<string>, thisOffset: number | undefined): void {
    const memory = this.#newRegister("object", "cells");
    if (thisOffset !== undefined) {
      this.#this = this.#newRegister("object", "this");
      this.#emit({ op: "load", to: this.#this, object: memory, offset: thisOffset });
    }
    for (const { name, offset, hasValue } of cells) {
      if (hasValue) this.#emit({ op: "load", to: this.#variable(name)!, object: memory, offset });
    }
    this.#block([line]);
    for (const { name, offset } of cells) {
      if (written.has(name)) this.#emit({ op: "store", object: memory, offset, value: this.#variable(name)! });
    }
    this.#end({ op: "return", value: undefined });
    this.#finish([memory], line.span);
  }

  /** The variables that a line uses and that are held in registers. */
  #variablesIn(line: Statement): { read: Set<string>; written: Set<string> } {
    const read = new Set<string>();
    const written = new Set<string>();
    const isOwn = (name: string) => {
      return this.#lookUp(name)?.type === "variable" && !this.#isGlobal(name) && this.#facts.variables.has(name);
    };
    const visit = (expression: Expression) => {
      if (expression.type === "name" && isOwn(expression.name)) read.add(expression.name);
      childrenOf(expression).forEach(visit);
    };
    walkStatements([line], (statement) => {
      expressionsOf(statement).forEach(visit);
      if (statement.type === "assign" && statement.target.type === "name" && isOwn(statement.target.name)) {
        written.add(statement.target.name);
      }
      if (statement.type === "for") for (const { name } of statement.names) if (isOwn(name)) written.add(name);
    });
    return { read, written };
  }

  // ---------------------------------------------------------- conditions

  /** Continues at `yes` if the condition is true, and at `no` otherwise. */
  #branchOn(condition: Expression, yes: Block, no: Block): void {
    if (!this.#facts.types.has(condition)) return this.#end({ op: "never" });
    if (condition.type === "unary") return this.#branchOn(condition.operand, no, yes);
    if (condition.type !== "logic") {
      this.#end({ op: "branch", condition: this.#as(this.#value(condition), "bool"), yes, no });
      return;
    }
    const right = this.#newBlock(condition.operator);
    if (condition.operator === "and") this.#branchOn(condition.left, right, no);
    else this.#branchOn(condition.left, yes, right);
    this.#begin(right);
    this.#branchOn(condition.right, yes, no);
  }

  #branchIf(operator: Comparison, left: Operand, right: Operand, yes: Block, no: Block): void {
    this.#end({ op: "branch", condition: this.#compare(operator, left, right), yes, no });
  }

  #compare(operator: Comparison, left: Operand, right: Operand): Operand {
    const to = this.#newRegister("bool");
    this.#emit({ op: "compare", operator, to, left, right });
    return to;
  }

  // --------------------------------------------------------- expressions

  #value(expression: Expression): Operand {
    const type = this.#facts.types.get(expression);
    if (!type) return NOTHING_VALUE; // never gets here
    const value = this.#evaluate(expression, type);
    if (type.size === 0) this.#end({ op: "never" });
    return value;
  }

  #evaluate(expression: Expression, type: Type): Operand {
    switch (expression.type) {
      case "number":
        return { type: expression.isWhole ? "whole" : "decimal", value: expression.value };
      case "bool":
        return { type: "bool", value: expression.value };
      case "text":
        return this.#join(this.#pieces([expression]), expression.span);
      case "name":
        return this.#readName(expression.name);
      case "list": {
        const items = expression.items.map((item) => this.#as(this.#value(item), "object"));
        const list = this.#runtime("new_list", "object", [whole(items.length)], expression.span);
        for (const item of items) this.#runtime("list_add", undefined, [list, item], expression.span);
        return list;
      }
      case "dictionary": {
        const dictionary = this.#runtime("new_dictionary", "object", [], expression.span);
        for (const { key, value } of expression.entries) {
          const entry = [this.#as(this.#value(key), "object"), this.#as(this.#value(value), "object")];
          this.#runtime("dictionary_set", undefined, [dictionary, ...entry], expression.span);
        }
        return dictionary;
      }
      case "unary": {
        if (expression.operator === "not") {
          return this.#compare("==", this.#as(this.#value(expression.operand), "bool"), { type: "bool", value: false });
        }
        const operand = this.#value(expression.operand);
        const operandType = this.#typeOf(expression.operand);
        const zero: Constant = { type: isExactly(operandType, "Decimal") ? "decimal" : "whole", value: 0 };
        const zeroType: Type = new Set([zero.type === "decimal" ? "Decimal" : "Whole"]);
        return this.#arithmetic("-", zero, zeroType, operand, operandType, expression.span);
      }
      case "arithmetic": {
        const { left, right, operator, span } = expression;
        const a = this.#value(left);
        const b = this.#value(right);
        return this.#arithmetic(operator, a, this.#typeOf(left), b, this.#typeOf(right), span);
      }
      case "comparison":
        return this.#comparison(expression);
      case "logic": {
        const result = this.#newRegister("bool");
        const yes = this.#newBlock("true");
        const no = this.#newBlock("false");
        const after = this.#newBlock("after");
        this.#branchOn(expression, yes, no);
        for (const [block, value] of [[yes, true], [no, false]] as const) {
          this.#begin(block);
          this.#emit({ op: "copy", to: result, from: { type: "bool", value } });
          this.#jump(after);
        }
        this.#begin(after);
        return result;
      }
      case "call":
        return this.#call(expression, type);
      case "index":
        return this.#readItem(expression, this.#value(expression.object), this.#value(expression.index));
      case "member":
        return this.#readField(expression, this.#value(expression.object));
    }
  }

  #readName(name: string): Operand {
    if (this.#lookUp(name)?.type === "field") return this.#loadField(this.#this!, this.#instance.parameters[0]!, name);
    if (!this.#isGlobal(name)) return this.#variable(name) ?? NOTHING_VALUE;
    const type = this.#context.checked.main.facts.variables.get(name);
    if (!type) return NOTHING_VALUE;
    const to = this.#newRegister(shapeFor(type), name);
    this.#emit({ op: "loadGlobal", to, name });
    return to;
  }

  #readField(expression: MemberExpression, object: Operand): Operand {
    return this.#loadField(object, this.#typeOf(expression.object), expression.member.name);
  }

  #loadField(object: Operand, type: Type, name: string): Operand {
    const to = this.#newRegister("object", name);
    this.#byOffset(object, type, name, (offset) => this.#emit({ op: "load", to, object, offset }));
    return to;
  }

  #readItem(expression: Expression & { type: "index" }, object: Operand, index: Operand): Operand {
    const type = this.#typeOf(expression.object);
    const name = isAll(type, "List") ? "list_get" : isAll(type, "Dictionary") ? "dictionary_get" : isExactly(type, "Text") ? "text_get" : "get_item";
    const position = this.#as(index, name === "list_get" || name === "text_get" ? "whole" : "object");
    return this.#runtime(name, "object", [object, position], expression.span);
  }

  #arithmetic(operator: ArithmeticOperator, a: Operand, aType: Type, b: Operand, bType: Type, span: Span): Operand {
    if (aType.size === 0 || bType.size === 0) return NOTHING_VALUE;
    if (aType.has("Text")) return this.#runtime("join_text", "object", [a, b], span);
    if ([...aType].some(isPlace)) return this.#runtime("join_lists", "object", [a, b], span);

    const isWhole = isExactly(aType, "Whole") && isExactly(bType, "Whole");
    if (isWhole && operator !== "/") {
      const to = this.#newRegister("whole");
      this.#emit({ op: "arithmetic", operator, to, left: this.#as(a, "whole"), right: this.#as(b, "whole"), span });
      return to;
    }

    const isSure = operator === "/" || operator === "//" || isExactly(aType, "Decimal") || isExactly(bType, "Decimal");
    if (!isSure) {
      const names = { "+": "number_add", "-": "number_subtract", "*": "number_multiply", "%": "number_remainder" };
      return this.#runtime(names[operator as "+"], "object", [this.#as(a, "object"), this.#as(b, "object")], span);
    }
    const left = this.#asDecimal(a, aType);
    const right = this.#asDecimal(b, bType);
    if (operator === "//") return this.#runtime("decimal_divide_down", "whole", [left, right], span);
    if (operator === "%") return this.#runtime("decimal_remainder", "decimal", [left, right], span);
    const to = this.#newRegister("decimal");
    this.#emit({ op: "arithmetic", operator, to, left, right, span });
    return to;
  }

  #comparison(expression: ComparisonExpression): Operand {
    const { operator, left, right, span } = expression;
    const a = this.#value(left);
    const aType = this.#typeOf(left);
    const isNegated = operator === "!=" || operator === "is not" || operator === "not in";
    const negate = (value: Operand) => (isNegated ? this.#compare("==", value, { type: "bool", value: false }) : value);

    const kind = this.#kindTest(expression);
    if (kind) return negate(this.#hasKind(a, aType, kind));

    const b = this.#value(right);
    const bType = this.#typeOf(right);
    if (aType.size === 0 || bType.size === 0) return NOTHING_VALUE;

    if (operator === "in" || operator === "not in") {
      const name = isAll(bType, "List") ? "list_has" : isAll(bType, "Dictionary") ? "dictionary_has" : isExactly(bType, "Text") ? "text_has" : "has_item";
      return negate(this.#runtime(name, "bool", [this.#as(b, "object"), this.#as(a, "object")], span));
    }

    const isOrder = operator !== "==" && operator !== "!=" && operator !== "is" && operator !== "is not";
    const comparison: Comparison = isOrder ? operator : isNegated ? "!=" : "==";
    const isNumber = (type: Type) => [...type].every((p) => p === "Whole" || p === "Decimal");
    if (isNumber(aType) && isNumber(bType)) {
      const isWhole = isExactly(aType, "Whole") && isExactly(bType, "Whole");
      if (isWhole) return this.#compare(comparison, this.#as(a, "whole"), this.#as(b, "whole"));
      return this.#compare(comparison, this.#asDecimal(a, aType), this.#asDecimal(b, bType));
    }
    if (isOrder) return this.#compare(comparison, this.#runtime("text_compare", "whole", [a, b], span), whole(0));
    if (isExactly(aType, "Bool") && isExactly(bType, "Bool")) {
      return this.#compare(comparison, this.#as(a, "bool"), this.#as(b, "bool"));
    }
    const name = isExactly(aType, "Text") && isExactly(bType, "Text") ? "text_equal" : "equal";
    return negate(this.#runtime(name, "bool", [this.#as(a, "object"), this.#as(b, "object")], span));
  }

  /** For `x is Text`, what to look for. */
  #kindTest({ operator, right }: ComparisonExpression): { test: (p: Possibility) => boolean; class?: string } | undefined {
    if ((operator !== "is" && operator !== "is not") || right.type !== "name") return undefined;
    const meaning = this.#lookUp(right.name);
    if (meaning?.type === "class") {
      return { class: meaning.info.name, test: (p) => isPlace(p) && isA(p.class, meaning.info) };
    }
    const test = meaning?.type === "builtin" ? KIND_TESTS.get(meaning.name) : undefined;
    return test && { test };
  }

  #hasKind(value: Operand, type: Type, kind: { test: (p: Possibility) => boolean; class?: string }): Operand {
    const passing = filter(type, kind.test);
    if (passing.size === type.size || passing.size === 0) return { type: "bool", value: passing.size > 0 };
    const object = this.#as(value, "object");
    if (kind.class !== undefined) {
      return this.#runtime("is_class", "bool", [object, { type: "class", name: kind.class }], NO_SPAN);
    }
    const found = this.#load(object, LAYOUT.kind, "whole");
    if (isMixedNumber(passing)) return this.#compare("<=", found, whole(KIND_NUMBERS.Decimal));
    return this.#compare("==", found, whole(kindNumber([...passing][0]!)));
  }

  // --------------------------------------------------------------- calls

  #call(expression: CallExpression, type: Type): Operand {
    const call = this.#facts.calls.get(expression);
    if (call?.type === "builtin") return this.#callBuiltin(call.name, expression, type);

    const object = expression.callee.type === "member" ? this.#value(expression.callee.object) : this.#this;
    const given = expression.arguments.map((argument) => this.#value(argument));
    if (!call) return NOTHING_VALUE;
    if (call.type === "instance") return this.#callInstance(call.target, given);

    const [only] = call.cases;
    const objectType = call.object ? this.#typeOf(call.object) : this.#instance.parameters[0]!;
    if (only?.target === "text") return this.#toText(object!, objectType, expression.span);

    const isUsed = without(type, "Nothing").size > 0;
    const result = isUsed && call.cases.length > 1 ? this.#newRegister("object") : undefined;
    let value: Operand = NOTHING_VALUE;
    this.#choose(
      object!,
      call.cases.map(({ kinds, target }) => ({
        classes: kinds.map((kind) => (typeof kind === "string" ? KIND_NUMBERS[kind] : kind.name)),
        run: () => {
          value =
            typeof target === "string"
              ? this.#callBuiltinMethod(target, kinds[0] === "List", object!, given, expression.span)
              : this.#callInstance(target, [object!, ...given]);
          if (result) this.#emit({ op: "copy", to: result, from: this.#as(value, "object") });
        },
      })),
    );
    return result ?? value;
  }

  #callInstance(target: Instance, given: readonly Operand[]): Operand {
    const shape = resultShape(target);
    const to = shape && this.#newRegister(shape);
    const values = given.map((value, index) => this.#as(value, shapeFor(target.parameters[index]!)));
    this.#emit({ op: "call", to, name: this.#context.names.get(target)!, arguments: values });
    return to ?? NOTHING_VALUE;
  }

  #callBuiltinMethod(name: string, isList: boolean, object: Operand, given: readonly Operand[], span: Span): Operand {
    const values = [object, ...given.map((value) => this.#as(value, "object"))];
    if (name === "get") return this.#runtime("dictionary_get_or", "object", values, span);
    return this.#runtime(`${isList ? "list" : "dictionary"}_${name}`, undefined, values, span);
  }

  #callBuiltin(name: string, { arguments: given, span }: CallExpression, type: Type): Operand {
    const [first] = given;
    switch (name) {
      case "print": {
        const parts = given.flatMap((argument, index) => (index === 0 ? [argument] : [" ", argument]));
        this.#show(this.#pieces([...parts, "\n"]), span);
        return NOTHING_VALUE;
      }
      case "input":
        if (first) this.#show(this.#pieces([first]), span);
        return this.#runtime("read_line", "object", [], span);
      case "input_number":
        return this.#runtime("read_number", "object", [first ? this.#value(first) : NOTHING_VALUE], span);
    }

    const value = this.#value(first!);
    const valueType = this.#typeOf(first!);
    switch (name) {
      case "len":
        return this.#load(value, LAYOUT.length, "whole");
      case "sum": {
        const total = this.#runtime("list_sum", "object", [value], span);
        return isExactly(type, "Decimal") ? this.#runtime("to_decimal", "decimal", [total], span) : total;
      }
      case "pause":
        this.#runtime("pause", undefined, [this.#asDecimal(value, valueType)], span);
        return NOTHING_VALUE;
      case "Number":
        if (!valueType.has("Text")) return value;
        return this.#runtime(isExactly(valueType, "Text") ? "text_to_number" : "to_number", "object", [value], span);
      case "Text":
        return this.#toText(value, valueType, span);
      default:
        return NOTHING_VALUE;
    }
  }

  // ---------------------------------------------------------------- text

  /**
   * Works out the values inside texts, so that they only have to be put
   * together. `"Hi {name}"` gives the pieces "Hi " and the value of `name`.
   */
  #pieces(parts: readonly (string | Expression)[]): Piece[] {
    const flat = parts.flatMap((part) => (typeof part !== "string" && part.type === "text" ? part.parts : [part]));
    const pieces: Piece[] = [];
    flat.forEach((part, index) => {
      if (typeof part === "string") {
        const last = pieces.at(-1);
        if (typeof last === "string") pieces[pieces.length - 1] = last + part;
        else pieces.push(part);
        return;
      }
      const type = this.#typeOf(part);
      const value = this.#value(part);
      if (type.size === 0) return;

      // Something later in the text could still change a list or an object,
      // and a `text` method could print. Then this must become text right now.
      const canChange = [...type].some(isPlace);
      const hasMethod = [...reachablePlaces([type])].some((place) => place.class?.methods.has("text"));
      const isFollowedByCall = flat.slice(index + 1).some((later) => typeof later !== "string" && hasCall(later));
      if (hasMethod || (canChange && isFollowedByCall)) pieces.push({ value: this.#toText(value, type, part.span), type: TEXT });
      else pieces.push({ value, type });
    });
    return pieces;
  }

  #show(pieces: readonly Piece[], span: Span): void {
    for (const piece of pieces) this.#append(SCREEN, piece, span);
  }

  #join(pieces: readonly Piece[], span: Span): Operand {
    const [only] = pieces;
    if (only === undefined) return { type: "text", value: "" };
    if (pieces.length === 1 && typeof only === "string") return { type: "text", value: only };
    if (pieces.length === 1 && typeof only !== "string" && isExactly(only.type, "Text")) return only.value;
    let text: Operand = this.#runtime("start_text", "object", [], span);
    for (const piece of pieces) text = this.#append(text, piece, span);
    return text;
  }

  /** Adds a piece to a text, or shows it on the screen. */
  #append(target: Operand, piece: Piece, span: Span): Operand {
    const isScreen = target === SCREEN;
    const { value, type } = typeof piece === "string" ? { value: { type: "text", value: piece } as const, type: TEXT } : piece;
    // Text and whole numbers can be shown without needing any memory.
    if (isScreen && isExactly(type, "Text")) return this.#runtime("write_text", undefined, [this.#as(value, "object")], span);
    if (isScreen && isExactly(type, "Whole")) return this.#runtime("write_whole", undefined, [this.#as(value, "whole")], span);

    const add = (name: string, added: Operand) => this.#runtime(name, isScreen ? undefined : "object", [target, added], span);
    if (isExactly(type, "Text")) return add("append_text", this.#as(value, "object"));
    if (isExactly(type, "Whole")) return add("append_whole", this.#as(value, "whole"));
    if (isExactly(type, "Decimal")) return add("append_decimal", this.#as(value, "decimal"));
    return add("append_value", this.#as(value, "object"));
  }

  #toText(value: Operand, type: Type, span: Span): Operand {
    return type.size === 0 ? NOTHING_VALUE : this.#join([{ value, type }], span);
  }

  // --------------------------------------------------------- conversions

  /** Changes how a value is held. The type must allow it. */
  #as(value: Operand, shape: Shape): Operand {
    if (value.type === "nothing") {
      if (shape === "object") return value;
      return shape === "bool" ? { type: "bool", value: false } : { type: shape, value: 0 };
    }
    if (shapeOf(value) === shape) return value;
    const to = this.#newRegister(shape);
    this.#emit({ op: "convert", to, from: value });
    return to;
  }

  #asDecimal(value: Operand, type: Type): Operand {
    if (isExactly(type, "Decimal")) return this.#as(value, "decimal");
    if (isExactly(type, "Whole")) return this.#as(this.#as(value, "whole"), "decimal");
    return type.size === 0 ? this.#as(NOTHING_VALUE, "decimal") : this.#runtime("to_decimal", "decimal", [value], NO_SPAN);
  }

  /** The value as a whole number, without anything after the point. */
  #roundDown(expression: Expression): Operand {
    const value = this.#value(expression);
    const type = this.#typeOf(expression);
    if (isExactly(type, "Whole") || type.size === 0) return this.#as(value, "whole");
    return this.#runtime("round_down", "whole", [this.#asDecimal(value, type)], expression.span);
  }

  // ------------------------------------------------------------- helpers

  get #facts() {
    return this.#instance.facts;
  }

  #typeOf(expression: Expression): Type {
    return this.#facts.types.get(expression) ?? new Set();
  }

  #lookUp(name: string) {
    return lookUp(name, this.#where, this.#context.checked.scope);
  }

  /** Whether a variable is in memory, because functions use it too. */
  #isGlobal(name: string): boolean {
    return this.#lookUp(name)?.type === "global" || (this.#where === "main" && this.#context.checked.scope.globals.has(name));
  }

  #variable(name: string): Register | undefined {
    const known = this.#variables.get(name);
    if (known) return known;
    const type = this.#facts.variables.get(name);
    if (!type) return undefined;
    const register = this.#newRegister(shapeFor(type), name);
    this.#variables.set(name, register);
    return register;
  }

  #newRegister(shape: Shape, name?: string): Register {
    this.#registers += 1;
    return { type: "register", id: this.#registers, shape, name };
  }

  #newBlock(name: string): Block {
    const count = (this.#blockNames.get(name) ?? 0) + 1;
    this.#blockNames.set(name, count);
    return { name: count === 1 ? name : `${name}_${count}`, depth: this.#depth, steps: [], end: { op: "never" } };
  }

  #begin(block: Block): void {
    this.#blocks.push(block);
    this.#current = block;
  }

  #emit(step: Step): void {
    this.#current.steps.push(step);
  }

  /** Ends the current block. Steps after it, until the next block begins, can never run. */
  #end(end: End): void {
    this.#current.end = end;
    this.#current = { name: "", depth: 0, steps: [], end: { op: "never" } };
  }

  #jump(to: Block): void {
    this.#end({ op: "jump", to });
  }

  #load(object: Operand, offset: number, shape: Shape): Register {
    const to = this.#newRegister(shape);
    this.#emit({ op: "load", to, object, offset });
    return to;
  }

  /** Counts with a register that cannot become too large. */
  #count(register: Register, by: Operand, span: Span): void {
    this.#emit({ op: "arithmetic", operator: "+", to: register, left: register, right: by, span });
  }

  #runtime(name: string, shape: Shape | undefined, given: readonly Operand[], span: Span): Operand {
    const to = shape && this.#newRegister(shape);
    this.#emit({ op: "runtime", to, name, arguments: given, span });
    return to ?? NOTHING_VALUE;
  }
}

/** Part of a text: written in the program, or a value to be shown. */
type Piece = string | { readonly value: Operand; readonly type: Type };

const NO_SPAN: Span = { start: 0, end: 0 };

const hasCall = (expression: Expression): boolean => expression.type === "call" || childrenOf(expression).some(hasCall);

const kindNumber = (possibility: Possibility): number =>
  KIND_NUMBERS[(isPlace(possibility) ? possibility.kind : possibility) as keyof typeof KIND_NUMBERS];
