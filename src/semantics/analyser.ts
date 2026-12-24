import { diagnose, type Diagnostic } from "../diagnostics/diagnostic.ts";
import { WARNINGS } from "../diagnostics/messages.ts";
import type { Localized } from "../diagnostics/messages.ts";
import type { SourceFile, Span } from "../diagnostics/source.ts";
import { findMethod, type Builtin } from "../language/vocabulary.ts";
import type {
  ArithmeticOperator,
  AssignStatement,
  CallExpression,
  ComparisonExpression,
  Expression,
  ForStatement,
  MemberExpression,
  Program,
  Statement,
  Target,
  TogetherStatement,
} from "../parser/ast.ts";
import {
  Effects,
  Instance,
  State,
  noFacts,
  placeOfEffect,
  type Call,
  type MethodCase,
} from "./analysis.ts";
import {
  BOOL,
  DECIMAL,
  KIND_TESTS,
  NOTHING,
  NOTHING_KNOWN,
  NUMBER,
  NUMBER_NAME,
  Place,
  TEXT,
  UNKNOWN,
  WHOLE,
  describe,
  filter,
  isNumber,
  isPlace,
  isWithin,
  knownPart,
  nameOf,
  namedKind,
  reachablePlaces,
  union,
  without,
  type Possibility,
  type Type,
} from "./kinds.ts";
import { lookUp, methodName, type ClassInfo, type FunctionInfo, type Scope, type Surroundings } from "./scope.ts";
import { closest } from "./similar.ts";

export interface AnalysisResult {
  readonly main: Instance;
  /** Every way a function is used in the program. */
  readonly instances: readonly Instance[];
  /** For classes with a `text` method: the instance used when printing. */
  readonly textMethods: ReadonlyMap<ClassInfo, Instance>;
  readonly diagnostics: readonly Diagnostic[];
}

/**
 * Works out what every value in the program can be, and reports operations
 * that cannot work.
 *
 * Nobody writes down what kind of value a variable holds, so this starts from
 * what is certain, such as 0 being a Whole, and follows the program line by
 * line. What it learns in one place can matter in another: a function's result
 * depends on its body, which may call other functions, or itself. So it goes
 * through the whole program again and again until nothing new is learned.
 */
export function analyse(program: Program, scope: Scope, source: SourceFile): AnalysisResult {
  return new Analyser(program, scope, source).run();
}

/** After this many different uses of one function, all further ones are treated as one. */
const MOST_INSTANCES = 20;

class Analyser {
  readonly #program: Program;
  readonly #scope: Scope;
  readonly #source: SourceFile;
  readonly #main = new Instance("main", []);

  // Knowledge about the whole program. It only grows.
  readonly #instances = new Map<FunctionInfo, { byKey: Map<string, Instance>; general?: Instance }>();
  readonly #creations = new Map<Place, Instance>();
  readonly #textMethods = new Map<ClassInfo, Instance>();
  readonly #globalTypes = new Map<string, Type>();
  readonly #places = new Map<number, Place>();
  /** Whether something was learned in this round. */
  #learned = false;

  // Where the analysis is now.
  #visited = new Set<Instance>();
  #current: Instance = this.#main;
  #effects = new Effects();
  #loops: { breaks: State[]; continues: State[] }[] = [];

  readonly #diagnostics = new Map<string, Diagnostic>();
  #reporting = false;

  constructor(program: Program, scope: Scope, source: SourceFile) {
    this.#program = program;
    this.#scope = scope;
    this.#source = source;
  }

  run(): AnalysisResult {
    do {
      this.#learned = false;
      this.#visited = new Set();
      this.#visit(this.#main);
    } while (this.#learned);

    // Now that everything is known, go through it once more to report mistakes.
    this.#reporting = true;
    this.#visited = new Set();
    this.#visit(this.#main);
    if (this.#diagnostics.size === 0) this.#warnAboutUncalled();
    this.#expectExplanations();

    return {
      main: this.#main,
      instances: [...this.#visited],
      textMethods: new Map([...this.#textMethods].filter(([, instance]) => this.#visited.has(instance))),
      diagnostics: [...this.#diagnostics.values()],
    };
  }

  /** Makes sure that no program is accepted while something about it is unclear. */
  #expectExplanations(): void {
    if ([...this.#diagnostics.values()].some(({ id }) => !WARNINGS.has(id))) return;
    for (const { facts, info } of this.#visited) {
      for (const type of facts.types.values()) {
        if (type.has("Unknown")) throw new Error(`A mistake in ${info?.name ?? "the program"} was found, but not reported`);
      }
    }
  }

  // ----------------------------------------------------------- functions

  /** Analyses the body of an instance, once per round. */
  #visit(instance: Instance): void {
    if (this.#visited.has(instance)) return;
    this.#visited.add(instance);

    const outer = { current: this.#current, effects: this.#effects, loops: this.#loops };
    this.#current = instance;
    this.#effects = new Effects();
    this.#loops = [];
    instance.facts = noFacts();

    if (instance.creates) this.#createObject(instance, instance.creates);
    else this.#runBody(instance);

    for (const effect of this.#effects.reads) this.#addTo(instance.effects.reads, effect);
    for (const effect of this.#effects.writes) this.#addTo(instance.effects.writes, effect);
    this.#current = outer.current;
    this.#effects = outer.effects;
    this.#loops = outer.loops;
  }

  #runBody(instance: Instance): void {
    const { info, parameters } = instance;
    const values = info?.owner ? parameters.slice(1) : parameters;
    const state = new State(info?.node.parameters.map(({ name }, index) => [name, values[index]!] as const));
    for (const [name, type] of state.variables) instance.facts.variables.set(name, type);

    this.#block(info?.node.body ?? this.#program.body, state);
    if (state.reachable) this.#growResult(instance, NOTHING);
  }

  #createObject(instance: Instance, place: Place): void {
    const given = [...instance.parameters];
    for (const { name, value } of place.class!.fields) {
      const type = value ? this.#value(value, new State()) : given.shift()!;
      this.#growField(place, name.name, type);
    }
    this.#growResult(instance, new Set([place]));
  }

  /** Finds or makes the instance of a function for these parameters. */
  #instanceOf(info: FunctionInfo, parameters: Type[], span: Span): Instance {
    let family = this.#instances.get(info);
    if (!family) this.#instances.set(info, (family = { byKey: new Map() }));
    if (family.general) return this.#widen(family.general, parameters);

    const key = parameters.map((type) => [...type].map((p) => (isPlace(p) ? p.id : p)).sort().join()).join("|");
    const known = family.byKey.get(key);
    if (known) return known;

    const instance = new Instance(info.name, parameters, { info, calledFrom: { span, name: this.#calledName(info) } });
    if (family.byKey.size < MOST_INSTANCES) family.byKey.set(key, instance);
    else family.general = instance;
    this.#learned = true;
    return instance;
  }

  #calledName({ name, owner }: FunctionInfo): Localized {
    const full = owner ? `${owner.name}.${name}` : name;
    return { en: full, am: full };
  }

  #widen(instance: Instance, parameters: readonly Type[]): Instance {
    parameters.forEach((type, index) => {
      if (isWithin(type, instance.parameters[index]!)) return;
      instance.parameters[index] = union(instance.parameters[index]!, type);
      this.#learned = true;
    });
    return instance;
  }

  /** Follows a call into an instance, and returns what comes back. */
  #enter(instance: Instance, span: Span, state: State): Type {
    this.#visit(instance);

    for (const name of instance.globals) this.#useGlobal(name, state, () => diagnose("functionNeedsValue", span, instance.name, name));

    // Objects that the function created for itself are of no concern to the
    // caller. Only what it could reach from outside matters.
    const outside = [...instance.parameters, ...[...instance.globals].map((name) => this.#globalTypes.get(name) ?? NOTHING_KNOWN)];
    const visible = new Set([...reachablePlaces(outside)].map(({ id }) => id));
    const isVisible = (effect: string) => {
      const place = placeOfEffect(effect);
      return place === undefined ? !effect.startsWith("local:") : visible.has(place);
    };
    for (const effect of instance.effects.reads) if (isVisible(effect)) this.#effects.reads.add(effect);
    for (const effect of instance.effects.writes) if (isVisible(effect)) this.#effects.writes.add(effect);
    return instance.result;
  }

  /** Notes that a variable of the main program is used from inside a function. */
  #useGlobal(name: string, state: State, explain: () => Diagnostic): void {
    if (this.#current !== this.#main) {
      this.#addTo(this.#current.globals, name);
      return;
    }
    const type = state.get(name);
    if (type.has("Unset")) this.#report(explain());
    const known = this.#globalTypes.get(name) ?? NOTHING_KNOWN;
    const grown = union(known, without(type, "Unset"));
    if (grown !== known) {
      this.#globalTypes.set(name, grown);
      this.#learned = true;
    }
  }

  // ---------------------------------------------------------- statements

  #block(body: readonly Statement[], state: State): void {
    for (const statement of body) {
      if (!state.reachable) return;
      this.#facts.reached.add(statement);
      this.#statement(statement, state);
    }
  }

  #statement(statement: Statement, state: State): void {
    switch (statement.type) {
      case "assign":
        return this.#assign(statement, state);
      case "expression":
        this.#evaluate(statement.value, state);
        if (statement.value.type !== "call") this.#report(diagnose("unusedValue", statement.span));
        return;
      case "return": {
        const type = statement.value ? this.#value(statement.value, state) : NOTHING;
        if (state.reachable) this.#growResult(this.#current, type);
        state.reachable = false;
        return;
      }
      case "break":
      case "continue": {
        const loop = this.#loops.at(-1)!;
        (statement.type === "break" ? loop.breaks : loop.continues).push(state.copy());
        state.reachable = false;
        return;
      }
      case "if": {
        const { yes, no } = this.#branch(statement.condition, state);
        this.#block(statement.then, yes);
        this.#block(statement.otherwise, no);
        yes.join(no);
        state.become(yes);
        return;
      }
      case "while":
        return this.#loop(statement.body, state, (head) => {
          const { yes, no } = this.#branch(statement.condition, head);
          return { inside: yes, after: no };
        });
      case "for":
        return this.#for(statement, state);
      case "repeat": {
        const count = this.#value(statement.count, state);
        this.#need(count, isNumber, NUMBER_NAME, statement.count.span);
        return this.#loop(statement.body, state, (head) => ({ inside: head.copy(), after: head }));
      }
      case "together":
        return this.#together(statement, state);
      case "pass":
        return;
    }
  }

  /**
   * Analyses a loop. What the variables hold at the start of a round depends on
   * the round before it, so this repeats until another round changes nothing.
   */
  #loop(body: readonly Statement[], state: State, enter: (head: State) => { inside: State; after: State }): void {
    if (!state.reachable) return;
    let head = state.copy();
    while (true) {
      const { inside, after } = enter(head.copy());
      const loop = { breaks: [] as State[], continues: [] as State[] };
      this.#loops.push(loop);
      this.#block(body, inside);
      this.#loops.pop();

      for (const jump of loop.continues) inside.join(jump);
      const next = head.copy();
      next.join(inside);
      if (next.equals(head)) {
        for (const jump of loop.breaks) after.join(jump);
        state.become(after);
        return;
      }
      head = next;
    }
  }

  #for({ names, source, end, body }: ForStatement, state: State): void {
    const type = this.#value(source, state);
    const items: Type[] = [NOTHING_KNOWN, NOTHING_KNOWN];

    if (end) {
      this.#need(type, isNumber, NUMBER_NAME, source.span);
      this.#need(this.#value(end, state), isNumber, NUMBER_NAME, end.span);
      items[0] = type.has("Unknown") ? UNKNOWN : filter(type, isNumber);
      if (names.length > 1) this.#report(diagnose("notADictionary", source.span, describe(type)));
    } else {
      const isSequence = (p: Possibility) => p === "Text" || (isPlace(p) && p.kind !== "Object");
      this.#need(type, isSequence, SEQUENCE_NAME, source.span);
      for (const possibility of type) {
        if (possibility === "Unknown") items.fill(UNKNOWN);
        if (possibility === "Text") items[0] = union(items[0]!, TEXT);
        if (!isPlace(possibility)) continue;
        this.#readPlace(possibility, "items");
        items[0] = union(items[0]!, possibility.kind === "Dictionary" ? possibility.keys : possibility.items);
        items[1] = union(items[1]!, possibility.items);
      }
      const isDictionary = (p: Possibility) => p === "Unknown" || (isPlace(p) && p.kind === "Dictionary");
      if (names.length > 1 && ![...type].every(isDictionary)) {
        this.#report(diagnose("notADictionary", source.span, describe(type)));
        items.fill(UNKNOWN);
      }
    }

    this.#loop(body, state, (head) => {
      const inside = head.copy();
      names.forEach(({ name }, index) => {
        const item = items[index] ?? UNKNOWN;
        if (item.size === 0) inside.reachable = false; // there is never anything to go through
        else this.#store({ type: "name", name, span: source.span }, item, inside);
      });
      return { inside, after: head };
    });
  }

  #assign(statement: AssignStatement, state: State): void {
    const { target, operator, value } = statement;
    const before = operator && this.#value(target, state);
    let type = this.#value(value, state);
    if (operator && before) type = this.#arithmetic(operator, before, type, statement, target, value);
    if (!state.reachable || type.size === 0) return;
    this.#facts.types.set(statement, type);
    this.#store(target, type, state);
  }

  /** Gives a variable, item or field a value. */
  #store(target: Target, type: Type, state: State): void {
    if (target.type === "name") {
      if (this.#lookUp(target.name)?.type === "field") {
        this.#storeField(this.#current.parameters[0]!, target.name, type);
        return;
      }
      state.set(target.name, type);
      this.#effects.writes.add(this.#variableEffect(target.name));
      const { variables } = this.#facts;
      variables.set(target.name, union(variables.get(target.name) ?? NOTHING_KNOWN, type));
      return;
    }

    if (target.type === "member") {
      const object = this.#value(target.object, state);
      if (this.#checkFields(target, object)) this.#storeField(object, target.member.name, type);
      return;
    }

    const object = this.#value(target.object, state);
    const index = this.#value(target.index, state);
    const canChange = (p: Possibility) => isPlace(p) && p.kind !== "Object";
    this.#need(object, canChange, CHANGEABLE_NAME, target.object.span);
    this.#checkIndex(object, index, target.index.span);
    for (const place of object) {
      if (!isPlace(place) || place.kind === "Object") continue;
      this.#growItems(place, type);
      if (place.kind === "Dictionary") this.#growKeys(place, index);
      this.#writePlace(place, "items");
    }
  }

  #storeField(object: Type, name: string, type: Type): void {
    for (const place of object) {
      if (!isPlace(place)) continue;
      this.#growField(place, name, type);
      this.#writePlace(place, name);
    }
  }

  // ------------------------------------------------------------ together

  #together(statement: TogetherStatement, state: State): void {
    this.#facts.beforeTogether.set(statement, new Map(state.variables));
    const before = state.copy();
    const outside = [...before.variables.values(), ...this.#current.parameters];

    const strands = statement.body.map((line) => {
      const outer = this.#effects;
      const effects = new Effects();
      this.#effects = effects;
      const own = before.copy();
      this.#block([line], own);
      this.#effects = outer;
      for (const effect of effects.reads) outer.reads.add(effect);
      for (const effect of effects.writes) outer.writes.add(effect);
      return { line, effects, state: own };
    });

    for (const { effects, state: own } of strands) {
      if (!own.reachable) state.reachable = false;
      for (const effect of effects.writes) {
        const name = /^(?:variable|local):(.*)$/.exec(effect)?.[1];
        if (name !== undefined) state.set(name, own.get(name));
      }
    }

    if (!this.#reporting) return;
    for (const name of this.#current.globals) outside.push(this.#globalTypes.get(name) ?? NOTHING_KNOWN);
    const visible = new Set([...reachablePlaces(outside)].map(({ id }) => id));
    strands.forEach((first, index) => {
      for (const second of strands.slice(index + 1)) this.#compareStrands(first, second, visible, before);
    });
  }

  /** Reports the first thing that one line changes and the other uses. */
  #compareStrands(first: Strand, second: Strand, visible: ReadonlySet<number>, before: State): void {
    const lineOf = ({ line }: Strand) => this.#source.lineAt(line.span.start);
    const [a, b] = [lineOf(first), lineOf(second)];
    const { span } = second.line;

    for (const [changing, using] of [[first, second], [second, first]] as const) {
      for (const effect of changing.effects.writes) {
        const isWritten = using.effects.writes.has(effect);
        if (!isWritten && !using.effects.reads.has(effect)) continue;

        const id = placeOfEffect(effect);
        if (id !== undefined && !visible.has(id)) continue; // each line created its own
        if (effect === "keyboard") return this.#report(diagnose("bothAsk", span, a, b));
        const name = id === undefined ? effect.slice(effect.indexOf(":") + 1) : this.#sharedName(id, first, second, before);
        if (name === undefined) {
          return this.#report(diagnose("maybeSameObject", span, a, b, nameOf(this.#places.get(id!)!)));
        }
        if (isWritten) return this.#report(diagnose("bothChange", span, a, b, name));
        return this.#report(diagnose("oneChangesOther", span, lineOf(changing), lineOf(using), name));
      }
    }
  }

  /** A variable that both lines use, and that can only be this one list, dictionary or object. */
  #sharedName(id: number, first: Strand, second: Strand, before: State): string | undefined {
    for (const effect of first.effects.reads) {
      const name = /^(?:variable|local):(.*)$/.exec(effect)?.[1];
      if (name === undefined || !second.effects.reads.has(effect)) continue;
      const [only, ...others] = effect === this.#variableEffect(name) ? before.get(name) : (this.#globalTypes.get(name) ?? []);
      if (others.length === 0 && only !== undefined && isPlace(only) && only.id === id) return name;
    }
    return undefined;
  }

  // --------------------------------------------------------- expressions

  /** What an expression can be, when its value is going to be used. */
  #value(expression: Expression, state: State): Type {
    const type = this.#evaluate(expression, state);
    if (!type.has("Nothing")) return type;
    const name = expression.type === "call" ? this.#source.text.slice(expression.callee.span.start, expression.callee.span.end) : "";
    const something = without(type, "Nothing");
    this.#report(diagnose(something.size === 0 ? "noResult" : "notAlwaysResult", expression.span, name));
    return something.size === 0 ? UNKNOWN : something;
  }

  #evaluate(expression: Expression, state: State): Type {
    if (!state.reachable) return NOTHING_KNOWN;
    const type = this.#evaluateNew(expression, state);
    this.#facts.types.set(expression, type);
    // Nothing is known yet, or this never gives back a value. Either way,
    // what comes after it does not need to be looked at in this round.
    if (type.size === 0) state.reachable = false;
    return type;
  }

  #evaluateNew(expression: Expression, state: State): Type {
    switch (expression.type) {
      case "number":
        return expression.isWhole ? WHOLE : DECIMAL;
      case "bool":
        return BOOL;
      case "text":
        for (const part of expression.parts) if (typeof part !== "string") this.#show(this.#value(part, state), part.span, state);
        return TEXT;
      case "name":
        return this.#name(expression.name, expression.span, state);
      case "list": {
        const place = this.#placeOf(expression, "List");
        for (const item of expression.items) this.#growItems(place, this.#value(item, state));
        return new Set([place]);
      }
      case "dictionary": {
        const place = this.#placeOf(expression, "Dictionary");
        for (const { key, value } of expression.entries) {
          const keyType = this.#value(key, state);
          this.#checkKey(keyType, key.span);
          this.#growKeys(place, keyType);
          this.#growItems(place, this.#value(value, state));
        }
        return new Set([place]);
      }
      case "unary": {
        if (expression.operator === "not") {
          this.#condition(expression.operand, state);
          return BOOL;
        }
        const type = this.#value(expression.operand, state);
        return this.#need(type, isNumber, NUMBER_NAME, expression.operand.span) ? type : UNKNOWN;
      }
      case "arithmetic": {
        const left = this.#value(expression.left, state);
        const right = this.#value(expression.right, state);
        return this.#arithmetic(expression.operator, left, right, expression, expression.left, expression.right);
      }
      case "comparison":
        return this.#comparison(expression, state);
      case "logic": {
        // The right side only runs if the left side did not decide the answer,
        // so it can rely on what the left side has checked.
        const { yes, no } = this.#branch(expression.left, state);
        this.#condition(expression.right, expression.operator === "and" ? yes : no);
        return state.reachable ? BOOL : NOTHING_KNOWN;
      }
      case "call":
        return this.#call(expression, state);
      case "index": {
        const object = this.#value(expression.object, state);
        const index = this.#value(expression.index, state);
        const hasItems = (p: Possibility) => p === "Text" || (isPlace(p) && p.kind !== "Object");
        if (!this.#need(object, hasItems, SEQUENCE_NAME, expression.object.span)) return UNKNOWN;
        this.#checkIndex(object, index, expression.index.span);
        let result: Type = object.has("Text") ? TEXT : NOTHING_KNOWN;
        for (const place of object) {
          if (!isPlace(place)) continue;
          this.#readPlace(place, "items");
          result = union(result, place.items);
        }
        return result;
      }
      case "member": {
        const object = this.#value(expression.object, state);
        if (!this.#checkFields(expression, object)) return UNKNOWN;
        return this.#readField(object, expression.member.name);
      }
    }
  }

  #name(name: string, span: Span, state: State): Type {
    const meaning = this.#lookUp(name);
    switch (meaning?.type) {
      case "variable": {
        const type = state.get(name);
        this.#effects.reads.add(this.#variableEffect(name));
        if (!type.has("Unset")) return type;
        this.#report(diagnose("noValueYet", span, name));
        const known = without(type, "Unset");
        return known.size === 0 ? UNKNOWN : known;
      }
      case "global":
        this.#useGlobal(name, state, () => diagnose("noValueYet", span, name));
        this.#effects.reads.add(`variable:${name}`);
        return this.#globalTypes.get(name) ?? NOTHING_KNOWN;
      case "field":
        return this.#readField(this.#current.parameters[0]!, name);
      default:
        this.#report(diagnose("notAValue", span, name));
        return UNKNOWN;
    }
  }

  #readField(object: Type, name: string): Type {
    let type = NOTHING_KNOWN;
    for (const place of object) {
      if (!isPlace(place)) continue;
      this.#readPlace(place, name);
      type = union(type, place.fields.get(name) ?? NOTHING_KNOWN);
    }
    return type;
  }

  /** What `left operator right` gives. Every combination of possibilities must work. */
  #arithmetic(
    operator: ArithmeticOperator,
    left: Type,
    right: Type,
    node: object,
    leftNode: Expression,
    rightNode: Expression,
  ): Type {
    if (left.size === 0 || right.size === 0) return NOTHING_KNOWN;

    let result = left.has("Unknown") || right.has("Unknown") ? UNKNOWN : NOTHING_KNOWN;
    for (const a of knownPart(left)) {
      for (const b of knownPart(right)) {
        const type = this.#combine(operator, a, b, node);
        if (type === undefined) return this.#cannotCombine(operator, left, right, [a, b], leftNode, rightNode);
        result = union(result, type);
      }
    }
    return result;
  }

  #combine(operator: ArithmeticOperator, a: Possibility, b: Possibility, node: object): Type | undefined {
    if (isNumber(a) && isNumber(b)) {
      if (operator === "/") return DECIMAL;
      if (operator === "//" || (a === "Whole" && b === "Whole")) return WHOLE;
      return DECIMAL;
    }
    if (operator !== "+") return undefined;
    if (a === "Text" && b === "Text") return TEXT;
    if (!isPlace(a) || !isPlace(b) || a.kind !== "List" || b.kind !== "List") return undefined;
    const joined = this.#placeOf(node, "List");
    for (const list of [a, b]) {
      this.#readPlace(list, "items");
      this.#growItems(joined, list.items);
    }
    return new Set([joined]);
  }

  #cannotCombine(
    operator: string,
    left: Type,
    right: Type,
    [a, b]: [Possibility, Possibility],
    leftNode: Expression,
    rightNode: Expression,
  ): Type {
    const span = { start: leftNode.span.start, end: rightNode.span.end };
    const labels = [
      { span: leftNode.span, text: describe(left) },
      { span: rightNode.span, text: describe(right) },
    ];
    const isTextAndNumber = operator === "+" && ((a === "Text" && isNumber(b)) || (isNumber(a) && b === "Text"));
    const mistake = isTextAndNumber
      ? diagnose("textAndNumber", span, this.#suggestText(leftNode, rightNode))
      : diagnose("cannotCombine", span, operator, nameOf(a), nameOf(b));
    this.#report({ ...mistake, labels });
    return UNKNOWN;
  }

  /** Rewrites `"Total: " + total` as `"Total: {total}"`. */
  #suggestText(left: Expression, right: Expression): string {
    const written = ({ span }: Expression) => this.#source.text.slice(span.start, span.end);
    if (left.type === "text") return `${written(left).slice(0, -1)}{${written(right)}}"`;
    if (right.type === "text") return `"{${written(left)}}${written(right).slice(1)}`;
    return "";
  }

  #comparison(expression: ComparisonExpression, state: State): Type {
    const { operator, left, right, span } = expression;
    const leftType = this.#value(left, state);
    if (this.#kindTest(expression) !== undefined) return state.reachable ? BOOL : NOTHING_KNOWN;
    const rightType = this.#value(right, state);
    if (!state.reachable) return NOTHING_KNOWN;

    if (operator === "in" || operator === "not in") {
      this.#need(rightType, (p) => p === "Text" || (isPlace(p) && p.kind !== "Object"), SEQUENCE_NAME, right.span);
      if (rightType.has("Text")) this.#need(leftType, (p) => p === "Text", namedKind("Text"), left.span);
      this.#readAll([leftType, rightType]);
      return BOOL;
    }

    if (operator === "==" || operator === "!=" || operator === "is" || operator === "is not") {
      this.#readAll([leftType, rightType]);
      const isUnclear = leftType.has("Unknown") || rightType.has("Unknown");
      const canBeEqual = isUnclear || [...leftType].some((a) => [...rightType].some((b) => isComparable(a, b)));
      if (!canBeEqual) this.#report(diagnose("neverEqual", span, describe(leftType), describe(rightType)));
      return BOOL;
    }

    for (const a of knownPart(leftType)) {
      for (const b of knownPart(rightType)) {
        if ((isNumber(a) && isNumber(b)) || (a === "Text" && b === "Text")) continue;
        this.#cannotCombine(operator, leftType, rightType, [a, b], left, right);
        return BOOL;
      }
    }
    return BOOL;
  }

  /** For `x is Text`, returns a test for that kind. For other comparisons, nothing. */
  #kindTest({ operator, right }: ComparisonExpression): ((possibility: Possibility) => boolean) | undefined {
    if ((operator !== "is" && operator !== "is not") || right.type !== "name") return undefined;
    const meaning = this.#lookUp(right.name);
    if (meaning?.type === "builtin") return KIND_TESTS.get(meaning.name);
    if (meaning?.type !== "class") return undefined;
    return (possibility) => isPlace(possibility) && isA(possibility.class, meaning.info);
  }

  // ---------------------------------------------------------- conditions

  #condition(expression: Expression, state: State): void {
    const type = this.#value(expression, state);
    const wrong = filter(knownPart(type), (possibility) => possibility !== "Bool");
    if (wrong.size > 0) this.#report(diagnose("notYesOrNo", expression.span, describe(wrong)));
  }

  /** Works out a condition, and what is known if it is true and if it is false. */
  #branch(condition: Expression, state: State): { yes: State; no: State } {
    this.#condition(condition, state);
    const yes = state.copy();
    const no = state.copy();
    this.#assume(condition, true, yes);
    this.#assume(condition, false, no);
    return { yes, no };
  }

  /** Updates the state with what follows from a condition being true or false. */
  #assume(condition: Expression, truth: boolean, state: State): void {
    if (!state.reachable) return;
    if (condition.type === "bool") {
      if (condition.value !== truth) state.reachable = false;
    } else if (condition.type === "unary") {
      this.#assume(condition.operand, !truth, state);
    } else if (condition.type === "logic") {
      const isBoth = truth === (condition.operator === "and");
      if (isBoth) {
        this.#assume(condition.left, truth, state);
        this.#assume(condition.right, truth, state);
        return;
      }
      const leftDecides = state.copy();
      this.#assume(condition.left, truth, leftDecides);
      this.#assume(condition.left, !truth, state);
      this.#assume(condition.right, truth, state);
      state.join(leftDecides);
    } else if (condition.type === "comparison") {
      const test = this.#kindTest(condition);
      const type = this.#facts.types.get(condition.left);
      if (!test || !type) return;
      const passes = truth === (condition.operator === "is");
      const { left } = condition;
      const isVariable = left.type === "name" && this.#lookUp(left.name)?.type === "variable";
      const kept = filter(isVariable ? state.get(left.name) : type, (p) => p === "Unknown" || test(p) === passes);
      if (kept.size === 0) state.reachable = false;
      else if (isVariable) state.set(left.name, kept);
    }
  }

  // --------------------------------------------------------------- calls

  #call(expression: CallExpression, state: State): Type {
    const { callee, span } = expression;
    if (callee.type === "member") return this.#methodCall(expression, callee, state);
    if (callee.type !== "name") {
      this.#report(diagnose("cannotCall", callee.span, describe(this.#value(callee, state))));
      return UNKNOWN;
    }

    const meaning = this.#lookUp(callee.name);
    const given = expression.arguments.map((argument) => this.#value(argument, state));
    if (!state.reachable) return NOTHING_KNOWN;
    const setCall = (call: Call) => void this.#facts.calls.set(expression, call);

    switch (meaning?.type) {
      case "function": {
        if (!this.#checkCount(callee.name, meaning.info.node.parameters.length, given.length, span)) return UNKNOWN;
        const target = this.#instanceOf(meaning.info, given, span);
        setCall({ type: "instance", target });
        return this.#enter(target, span, state);
      }
      case "class": {
        const needed = meaning.info.fields.filter(({ value }) => value === undefined).length;
        if (!this.#checkCount(callee.name, needed, given.length, span)) return UNKNOWN;
        const place = this.#placeOf(expression, "Object", meaning.info);
        let target = this.#creations.get(place);
        if (!target) {
          const name = { en: callee.name, am: callee.name };
          target = new Instance(callee.name, given, { creates: place, calledFrom: { span, name } });
          this.#creations.set(place, target);
        }
        this.#widen(target, given);
        setCall({ type: "instance", target });
        return this.#enter(target, span, state);
      }
      case "method": {
        const { type, cases } = this.#callMethods(this.#current.parameters[0]!, callee.name, given, callee.span, span, state);
        setCall({ type: "method", object: undefined, cases });
        return type;
      }
      case "builtin":
        setCall({ type: "builtin", name: meaning.name });
        return this.#callBuiltin(meaning.name, expression, given, state);
      case "variable":
      case "global":
      case "field":
        this.#report(diagnose("cannotCall", callee.span, describe(this.#name(callee.name, callee.span, state))));
        return UNKNOWN;
      default:
        return UNKNOWN; // already reported as an unknown name
    }
  }

  #methodCall(expression: CallExpression, callee: MemberExpression, state: State): Type {
    const object = this.#value(callee.object, state);
    const given = expression.arguments.map((argument) => this.#value(argument, state));
    if (!state.reachable) return NOTHING_KNOWN;
    if (knownPart(object).size === 0) return UNKNOWN;

    const { type, cases } = this.#callMethods(knownPart(object), callee.member.name, given, callee.member.span, expression.span, state);
    this.#facts.calls.set(expression, { type: "method", object: callee.object, cases });
    return object.has("Unknown") ? UNKNOWN : type;
  }

  /** Calls a method on everything the object can be. */
  #callMethods(
    object: Type,
    written: string,
    given: Type[],
    nameSpan: Span,
    span: Span,
    state: State,
  ): { type: Type; cases: MethodCase[] } {
    const name = methodName(written);
    const wrong = { type: UNKNOWN, cases: [] };

    // Every value has the method `text`, and printing knows how to use it.
    if (name === "text") {
      if (!this.#checkCount(written, 0, given.length, span)) return wrong;
      this.#show(object, span, state);
      return { type: TEXT, cases: [{ kinds: [], target: "text" }] };
    }

    let type = NOTHING_KNOWN;
    const cases: MethodCase[] = [];
    const byMethod = new Map<FunctionInfo, Place[]>();
    for (const possibility of object) {
      const method = isPlace(possibility) ? possibility.class?.methods.get(name) : undefined;
      if (isPlace(possibility) && method) {
        byMethod.set(method, [...(byMethod.get(method) ?? []), possibility]);
        continue;
      }
      const builtin = isPlace(possibility) ? this.#callBuiltinMethod(possibility, name, given, span) : undefined;
      if (builtin === undefined) {
        this.#reportNoMember(possibility, written, nameSpan);
        return wrong;
      }
      if (builtin === "wrong") return wrong;
      type = union(type, builtin);
      const kind = (possibility as Place).kind as "List" | "Dictionary";
      if (!cases.some(({ kinds }) => kinds[0] === kind)) cases.push({ kinds: [kind], target: name as "add" });
    }

    for (const [info, places] of byMethod) {
      if (!this.#checkCount(written, info.node.parameters.length, given.length, span)) return wrong;
      const target = this.#instanceOf(info, [new Set(places), ...given], span);
      cases.push({ kinds: [...new Set(places.map((place) => place.class!))], target });
      type = union(type, this.#enter(target, span, state));
    }
    return { type, cases };
  }

  #callBuiltinMethod(place: Place, name: string, given: Type[], span: Span): Type | "wrong" | undefined {
    const check = (count: number) => this.#checkCount(name, count, given.length, span);
    const [first, second] = given;
    if (place.kind === "List" && name === "add") {
      if (!check(1)) return "wrong";
      this.#growItems(place, first!);
      this.#writePlace(place, "items");
      return NOTHING;
    }
    if (place.kind !== "Object" && name === "remove") {
      if (!check(1)) return "wrong";
      this.#readAll([first!, place.items, place.keys]);
      this.#writePlace(place, "items");
      return NOTHING;
    }
    if (place.kind === "Dictionary" && name === "get") {
      if (!check(2)) return "wrong";
      this.#readPlace(place, "items");
      return union(place.items, second!);
    }
    return undefined;
  }

  #callBuiltin(name: Builtin, expression: CallExpression, given: Type[], state: State): Type {
    const { span } = expression;
    const [first] = given;
    const firstSpan = expression.arguments[0]?.span ?? span;
    const written = expression.callee.type === "name" ? expression.callee.name : name;
    const checkCount = (count: number) => this.#checkCount(written, count, given.length, span);

    switch (name) {
      case "print":
        given.forEach((type, index) => this.#show(type, expression.arguments[index]!.span, state));
        return NOTHING;
      case "input":
      case "input_number":
        if (given.length > 0) {
          if (!checkCount(1)) return UNKNOWN;
          this.#need(first!, (p) => p === "Text", namedKind("Text"), firstSpan);
        }
        this.#effects.writes.add("keyboard");
        return name === "input" ? TEXT : NUMBER;
      case "len":
        if (!checkCount(1)) return UNKNOWN;
        this.#need(first!, (p) => p === "Text" || (isPlace(p) && p.kind !== "Object"), SEQUENCE_NAME, firstSpan);
        for (const place of first!) if (isPlace(place)) this.#readPlace(place, "items");
        return WHOLE;
      case "sum": {
        if (!checkCount(1)) return UNKNOWN;
        if (!this.#need(first!, (p) => isPlace(p) && p.kind === "List", namedKind("List"), firstSpan)) return UNKNOWN;
        let items = NOTHING_KNOWN;
        for (const place of first!) {
          if (!isPlace(place)) continue;
          this.#readPlace(place, "items");
          items = union(items, place.items);
        }
        if (!this.#need(items, isNumber, NUMBERS_NAME, firstSpan)) return UNKNOWN;
        return items.size === 0 ? WHOLE : items;
      }
      case "pause":
        if (!checkCount(1)) return UNKNOWN;
        this.#need(first!, isNumber, NUMBER_NAME, firstSpan);
        return NOTHING;
      case "Number":
        if (!checkCount(1)) return UNKNOWN;
        if (!this.#need(first!, (p) => p === "Text" || isNumber(p), TEXT_OR_NUMBER_NAME, firstSpan)) return UNKNOWN;
        return first!.has("Text") ? NUMBER : first!;
      case "Text":
        if (!checkCount(1)) return UNKNOWN;
        this.#show(first!, firstSpan, state);
        return TEXT;
      default:
        this.#report(diagnose("cannotCall", expression.callee.span, namedKind(name)));
        return UNKNOWN;
    }
  }

  /** Notes that a value is turned into text, which can call `text` methods. */
  #show(type: Type, span: Span, state: State): void {
    for (const place of this.#readAll([type])) {
      const info = place.class?.methods.get("text");
      if (!place.class || !info) continue;
      const { name } = info.node;
      if (info.node.parameters.length > 0) {
        this.#report(diagnose("wrongCount", name.span, name.name, info.node.parameters.length, 0));
        continue;
      }
      let instance = this.#textMethods.get(place.class);
      if (!instance) {
        instance = new Instance(info.name, [NOTHING_KNOWN], { info, calledFrom: { span, name: this.#calledName(info) } });
        this.#textMethods.set(place.class, instance);
      }
      this.#widen(instance, [new Set([place])]);
      const result = this.#enter(instance, span, state);
      const wrong = filter(result, (possibility) => possibility !== "Text" && possibility !== "Unknown");
      if (wrong.size > 0) this.#report(diagnose("textMustReturnText", name.span, describe(wrong)));
    }
  }

  // -------------------------------------------------------------- checks

  /** Reports a mistake if the type can be something that does not pass the test. */
  #need(type: Type, test: (possibility: Possibility) => boolean, needed: Localized, span: Span): boolean {
    const wrong = filter(knownPart(type), (possibility) => !test(possibility));
    if (wrong.size === 0) return !type.has("Unknown");
    this.#report(diagnose("wrongKind", span, describe(type), needed));
    return false;
  }

  #checkIndex(object: Type, index: Type, span: Span): void {
    const hasPositions = [...object].some((p) => p === "Text" || (isPlace(p) && p.kind === "List"));
    if (hasPositions) this.#need(index, (p) => p === "Whole", namedKind("Whole"), span);
    else this.#checkKey(index, span);
  }

  #checkKey(key: Type, span: Span): void {
    this.#need(key, (possibility) => !isPlace(possibility), KEY_NAME, span);
  }

  #checkCount(name: string, needed: number, given: number, span: Span): boolean {
    if (needed === given) return true;
    this.#report(diagnose("wrongCount", span, name, needed, given));
    return false;
  }

  #checkFields({ member }: MemberExpression, object: Type): boolean {
    for (const possibility of knownPart(object)) {
      const owner = isPlace(possibility) ? possibility.class : undefined;
      if (owner?.fields.some(({ name }) => name.name === member.name)) continue;
      const isMethod = owner?.methods.has(methodName(member.name)) || (!owner && findMethod(member.name) !== undefined);
      if (isMethod) this.#report(diagnose("memberIsMethod", member.span, member.name));
      else this.#reportNoMember(possibility, member.name, member.span);
      return false;
    }
    return !object.has("Unknown");
  }

  #reportNoMember(possibility: Possibility, name: string, span: Span): void {
    const owner = isPlace(possibility) ? possibility.class : undefined;
    const known = new Set(["text"]);
    if (owner) {
      for (const field of owner.fields) known.add(field.name.name);
      for (const method of owner.methods.values()) known.add(method.name);
    } else if (isPlace(possibility)) {
      for (const method of possibility.kind === "List" ? ["add", "remove"] : ["remove", "get"]) known.add(method);
    }
    const similar = name === "append" || name === "push" ? "add" : closest(name, known);
    const kind = nameOf(possibility);
    const suggested = similar !== undefined && (known.has(similar) || known.has("add"));
    this.#report(suggested ? diagnose("similarMember", span, kind, name, similar) : diagnose("noMember", span, kind, name));
  }

  #warnAboutUncalled(): void {
    const called = new Set([...this.#visited].map(({ info }) => info));
    for (const info of this.#scope.functions.values()) {
      if (!called.has(info)) this.#report(diagnose("neverCalled", info.node.name.span, info.name));
    }
  }

  // ------------------------------------------------------------- helpers

  get #facts() {
    return this.#current.facts;
  }

  #lookUp(name: string) {
    const where: Surroundings = this.#current === this.#main ? "main" : (this.#current.info ?? "class");
    return lookUp(name, where, this.#scope);
  }

  /** Places are remembered, so the same line always stands for the same place. */
  #placeOf(node: object, kind: Place["kind"], classInfo?: ClassInfo): Place {
    const { places } = this.#current;
    let place = places.get(node);
    if (!place) {
      place = new Place(kind, classInfo);
      places.set(node, place);
      this.#places.set(place.id, place);
      this.#learned = true;
    }
    return place;
  }

  #variableEffect(name: string): string {
    return this.#current === this.#main ? `variable:${name}` : `local:${name}`;
  }

  #readPlace(place: Place, part: string): void {
    this.#effects.reads.add(`place:${place.id}.${part}`);
  }

  #writePlace(place: Place, part: string): void {
    this.#effects.writes.add(`place:${place.id}.${part}`);
  }

  /** Notes that everything inside these values is read, and returns their places. */
  #readAll(types: Iterable<Type>): Set<Place> {
    const places = reachablePlaces(types);
    for (const place of places) {
      if (place.class) for (const { name } of place.class.fields) this.#readPlace(place, name.name);
      else this.#readPlace(place, "items");
    }
    return places;
  }

  #growItems(place: Place, type: Type): void {
    if (isWithin(type, place.items)) return;
    place.items = union(place.items, type);
    this.#learned = true;
  }

  #growKeys(place: Place, type: Type): void {
    if (isWithin(type, place.keys)) return;
    place.keys = union(place.keys, type);
    this.#learned = true;
  }

  #growField(place: Place, name: string, type: Type): void {
    const known = place.fields.get(name) ?? NOTHING_KNOWN;
    if (isWithin(type, known)) return;
    place.fields.set(name, union(known, type));
    this.#learned = true;
  }

  #growResult(instance: Instance, type: Type): void {
    if (isWithin(type, instance.result)) return;
    instance.result = union(instance.result, type);
    this.#learned = true;
  }

  #addTo(set: Set<string>, item: string): void {
    if (set.has(item)) return;
    set.add(item);
    this.#learned = true;
  }

  #report(diagnostic: Diagnostic): void {
    if (!this.#reporting) return;
    const { id, span } = diagnostic;
    const key = `${id}:${span.start}:${span.end}`;
    if (this.#diagnostics.has(key)) return;

    // What a function does wrong can depend on what it was called with.
    const { calledFrom, parameters } = this.#current;
    if (calledFrom && parameters.length > 0) {
      const line = this.#source.lineAt(calledFrom.span.start);
      const { name } = calledFrom;
      const note = {
        en: `This happens when ${name.en} is used on line ${line}.`,
        am: `ይህ የሚሆነው ${name.am} በመስመር ${line} ላይ ጥቅም ላይ ሲውል ነው።`,
      };
      this.#diagnostics.set(key, { ...diagnostic, note });
      return;
    }
    this.#diagnostics.set(key, diagnostic);
  }
}

interface Strand {
  readonly line: Statement;
  readonly effects: Effects;
}

/** Whether a class is another class, or builds on it. */
export function isA(info: ClassInfo | undefined, ancestor: ClassInfo): boolean {
  for (let current = info; current; current = current.parent) if (current === ancestor) return true;
  return false;
}

/** Whether two values could ever be equal. */
function isComparable(a: Possibility, b: Possibility): boolean {
  if (isNumber(a) && isNumber(b)) return true;
  if (isPlace(a) && isPlace(b)) return a.kind === b.kind && a.class === b.class;
  return a === b;
}

const join = (...kinds: Parameters<typeof namedKind>[0][]): Localized => {
  const names = kinds.map(namedKind);
  return { en: names.map(({ en }) => en).join(" or "), am: names.map(({ am }) => am).join(" ወይም ") };
};
const SEQUENCE_NAME = join("List", "Dictionary", "Text");
const CHANGEABLE_NAME = join("List", "Dictionary");
const TEXT_OR_NUMBER_NAME = join("Text", "Number");
const KEY_NAME = join("Text", "Number", "Bool");
const NUMBERS_NAME: Localized = { en: "a List of Numbers", am: "የቁጥሮች ዝርዝር" };
