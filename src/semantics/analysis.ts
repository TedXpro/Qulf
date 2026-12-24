import type { Localized } from "../diagnostics/messages.ts";
import type { Span } from "../diagnostics/source.ts";
import type { Builtin } from "../language/vocabulary.ts";
import type { CallExpression, Expression, Statement, TogetherStatement } from "../parser/ast.ts";
import { NOTHING_KNOWN, UNSET, isWithin, union, type Place, type Type } from "./kinds.ts";
import type { ClassInfo, FunctionInfo } from "./scope.ts";

/** What a call does, once it is known what is being called. */
export type Call =
  | { readonly type: "builtin"; readonly name: Builtin }
  | { readonly type: "instance"; readonly target: Instance }
  /** A method of this object, or of `object`. Different classes can have different ones. */
  | { readonly type: "method"; readonly object: Expression | undefined; readonly cases: readonly MethodCase[] };

export interface MethodCase {
  readonly kinds: readonly ("List" | "Dictionary" | ClassInfo)[];
  readonly target: Instance | "add" | "remove" | "get" | "text";
}

/** What was found out about the body of a function. */
export interface Facts {
  /** What each expression can be. Expressions that are never reached are not in here. */
  readonly types: Map<object, Type>;
  readonly calls: Map<CallExpression, Call>;
  /** Everything each variable can be, over its whole life. */
  readonly variables: Map<string, Type>;
  readonly reached: Set<Statement>;
  /** What the variables are when a `together` block begins. */
  readonly beforeTogether: Map<TogetherStatement, ReadonlyMap<string, Type>>;
}

export const noFacts = (): Facts => ({
  types: new Map(),
  calls: new Map(),
  variables: new Map(),
  reached: new Set(),
  beforeTogether: new Map(),
});

/**
 * One way a function is used.
 *
 * `add(1, 2)` and `add("a", "b")` use the same function in two ways. Each is
 * analysed and compiled separately, as if there were two functions.
 */
export class Instance {
  readonly name: string;
  /** The function, or undefined for the main program and for creating objects. */
  readonly info: FunctionInfo | undefined;
  /** For creating an object: the place that the object belongs to. */
  readonly creates: Place | undefined;
  /** What the parameters can be. For a method, the object comes first. */
  readonly parameters: Type[];
  /** What the function gives back. */
  result: Type = NOTHING_KNOWN;
  /** Variables of the main program that it uses, also through other functions. */
  readonly globals = new Set<string>();
  readonly effects = new Effects();
  /** Where it was first called from. */
  readonly calledFrom: { readonly span: Span; readonly name: Localized } | undefined;
  /** The places of the lists, dictionaries and objects it creates. */
  readonly places = new Map<object, Place>();
  facts: Facts = noFacts();

  constructor(
    name: string,
    parameters: Type[],
    details: { info?: FunctionInfo; creates?: Place; calledFrom?: { span: Span; name: Localized } } = {},
  ) {
    this.name = name;
    this.parameters = parameters;
    this.info = details.info;
    this.creates = details.creates;
    this.calledFrom = details.calledFrom;
  }
}

/**
 * What some code reads and changes. Each entry is one of:
 *
 * - `variable:x`, a variable of the main program
 * - `local:x`, a variable of the function
 * - `keyboard`
 * - `place:7.items` or `place:7.name`, the contents of a list, dictionary or object
 */
export class Effects {
  readonly reads = new Set<string>();
  readonly writes = new Set<string>();
}

/** The place that an effect is about, if it is about one. */
export function placeOfEffect(effect: string): number | undefined {
  const id = /^place:(\d+)/.exec(effect)?.[1];
  return id === undefined ? undefined : Number(id);
}

/** What the variables can be at one point of the program. */
export class State {
  /** False after `return`, `break` and `continue`, and in code that can never run. */
  reachable = true;
  #variables: Map<string, Type>;

  constructor(variables: Iterable<readonly [string, Type]> = []) {
    this.#variables = new Map(variables);
  }

  get variables(): ReadonlyMap<string, Type> {
    return this.#variables;
  }

  get(name: string): Type {
    return this.#variables.get(name) ?? UNSET;
  }

  set(name: string, type: Type): void {
    this.#variables.set(name, type);
  }

  copy(): State {
    const copy = new State(this.#variables);
    copy.reachable = this.reachable;
    return copy;
  }

  become(other: State): void {
    this.#variables = new Map(other.#variables);
    this.reachable = other.reachable;
  }

  /** Two paths come together here: each variable can be what it was on either. */
  join(other: State): void {
    if (!other.reachable) return;
    if (!this.reachable) return this.become(other);
    for (const name of new Set([...this.#variables.keys(), ...other.#variables.keys()])) {
      this.set(name, union(this.get(name), other.get(name)));
    }
  }

  equals(other: State): boolean {
    if (this.reachable !== other.reachable) return false;
    const names = new Set([...this.#variables.keys(), ...other.#variables.keys()]);
    return [...names].every((name) => isWithin(this.get(name), other.get(name)) && isWithin(other.get(name), this.get(name)));
  }
}
