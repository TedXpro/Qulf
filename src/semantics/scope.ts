import { diagnose, type Diagnostic } from "../diagnostics/diagnostic.ts";
import { findBuiltin, findMethod, type Builtin } from "../language/vocabulary.ts";
import {
  childrenOf,
  expressionsOf,
  walkStatements,
  type ClassNode,
  type Expression,
  type FieldNode,
  type FunctionNode,
  type Identifier,
  type Program,
  type Statement,
} from "../parser/ast.ts";
import { closest } from "./similar.ts";

/** A function or method, and the variables that belong to it. */
export interface FunctionInfo {
  readonly name: string;
  readonly node: FunctionNode;
  /** The class this is a method of. */
  readonly owner: ClassInfo | undefined;
  readonly variables: ReadonlySet<string>;
}

export interface ClassInfo {
  readonly name: string;
  readonly node: ClassNode;
  parent: ClassInfo | undefined;
  /** All fields, starting with those of the parent. */
  fields: readonly FieldNode[];
  /** All methods, including inherited ones that are not replaced. */
  methods: ReadonlyMap<string, FunctionInfo>;
}

/** What a name refers to. */
export type Meaning =
  | { readonly type: "variable" }
  /** A variable of the main program, used inside a function. */
  | { readonly type: "global" }
  | { readonly type: "field" }
  | { readonly type: "method" }
  | { readonly type: "function"; readonly info: FunctionInfo }
  | { readonly type: "class"; readonly info: ClassInfo }
  | { readonly type: "builtin"; readonly name: Builtin };

/** The main program has variables, but it is not a function. */
export type Surroundings = FunctionInfo | "main" | "class";

/** Everything that is defined in a program. */
export interface Scope {
  readonly functions: ReadonlyMap<string, FunctionInfo>;
  readonly classes: ReadonlyMap<string, ClassInfo>;
  /** The variables of the main program. */
  readonly variables: ReadonlySet<string>;
  /** Those that are also used inside functions, so they need a fixed place in memory. */
  readonly globals: ReadonlySet<string>;
}

/** Methods such as `add` can be written in either language. Others have only their own name. */
export const methodName = (written: string): string => findMethod(written) ?? written;

/** Finds what a name means at some place in the program. */
export function lookUp(name: string, where: Surroundings, scope: Scope): Meaning | undefined {
  if (typeof where === "object") {
    if (where.owner?.fields.some((field) => field.name.name === name)) return { type: "field" };
    if (where.variables.has(name)) return { type: "variable" };
    if (where.owner?.methods.has(methodName(name))) return { type: "method" };
  }
  if (scope.variables.has(name)) return { type: where === "main" ? "variable" : "global" };
  const functionInfo = scope.functions.get(name);
  if (functionInfo) return { type: "function", info: functionInfo };
  const classInfo = scope.classes.get(name);
  if (classInfo) return { type: "class", info: classInfo };
  const builtin = findBuiltin(name);
  return builtin && { type: "builtin", name: builtin };
}

/** What people coming from other languages may write, and what Qulf calls it. */
const HABITS: ReadonlyMap<string, string> = new Map([
  ["True", "true"],
  ["False", "false"],
  ["str", "Text"],
  ["string", "Text"],
  ["int", "Number"],
  ["float", "Number"],
  ["dict", "Dictionary"],
  ["list", "List"],
  ["range", "to"],
  ["println", "print"],
  ["sleep", "pause"],
]);

/** Collects the definitions of a program and checks that every name means something. */
export function buildScope(program: Program): { scope: Scope; diagnostics: Diagnostic[] } {
  const diagnostics: Diagnostic[] = [];
  const report = (diagnostic: Diagnostic) => void diagnostics.push(diagnostic);

  const functions = new Map<string, FunctionInfo>();
  const classes = new Map<string, ClassInfo>();
  const taken = new Set<string>();
  const define = ({ name, span }: Identifier): boolean => {
    if (findBuiltin(name) !== undefined) report(diagnose("nameIsBuiltin", span, name));
    else if (taken.has(name)) report(diagnose("nameTaken", span, name));
    else return Boolean(taken.add(name));
    return false;
  };

  for (const node of program.classes) {
    if (define(node.name)) {
      classes.set(node.name.name, { name: node.name.name, node, parent: undefined, fields: [], methods: new Map() });
    }
  }
  for (const node of program.functions) {
    if (!define(node.name)) continue;
    functions.set(node.name.name, { name: node.name.name, node, owner: undefined, variables: variablesOf(node) });
  }
  linkClasses(classes, report);

  const variables = assignedIn(program.body);
  const globals = new Set<string>();
  const scope: Scope = { functions, classes, variables, globals };

  // Check every part of the program, and note which variables are read where.
  const readInMain = new Set<string>();
  const checkIn = (where: Surroundings, body: readonly Statement[], read: Set<string>) => {
    checkAssignments(body, where, scope, report);
    checkJumps(body, where, report);
    forEachExpression(body, (expression) => {
      if (expression.type !== "name") return;
      const meaning = lookUp(expression.name, where, scope);
      if (meaning === undefined) report(explainUnknown(expression.name, expression.span, where, scope));
      if (meaning?.type === "variable") read.add(expression.name);
      if (meaning?.type === "global") globals.add(expression.name);
    });
  };

  checkIn("main", program.body, readInMain);
  for (const info of allFunctions(scope)) {
    checkParameters(info, report);
    const read = new Set(info.node.parameters.map(({ name }) => name));
    checkIn(info, info.node.body, read);
    warnAboutUnused(info.node.body, read, info, scope, report);
  }
  for (const info of classes.values()) {
    for (const { value } of info.node.fields) if (value) checkIn("class", [{ type: "expression", value, span: value.span }], new Set());
  }
  warnAboutUnused(program.body, readInMain.union(globals), "main", scope, report);

  return { scope, diagnostics };
}

/** Every function and method, each once. */
export function* allFunctions(scope: Scope): Generator<FunctionInfo> {
  yield* scope.functions.values();
  for (const info of scope.classes.values()) {
    for (const method of info.methods.values()) if (method.owner === info) yield method;
  }
}

/** Connects classes to their parents, and collects inherited fields and methods. */
function linkClasses(classes: ReadonlyMap<string, ClassInfo>, report: (diagnostic: Diagnostic) => void): void {
  for (const info of classes.values()) {
    const { parent } = info.node;
    if (!parent) continue;
    const parentInfo = classes.get(parent.name);
    if (!parentInfo && findBuiltin(parent.name) !== "Object") report(diagnose("notAClass", parent.span, parent.name));
    info.parent = parentInfo;
  }

  for (const info of classes.values()) {
    const seen = new Set<ClassInfo>();
    for (let current: ClassInfo | undefined = info; current; current = current.parent) {
      if (seen.has(current)) {
        report(diagnose("parentCycle", info.node.name.span, info.name));
        info.parent = undefined;
        break;
      }
      seen.add(current);
    }
  }

  const finished = new Set<ClassInfo>();
  const finish = (info: ClassInfo): void => {
    if (finished.has(info)) return;
    finished.add(info);
    if (info.parent) finish(info.parent);

    const fields = [...(info.parent?.fields ?? [])];
    for (const field of info.node.fields) {
      const { name, span } = field.name;
      if (findBuiltin(name) !== undefined) report(diagnose("nameIsBuiltin", span, name));
      else if (fields.some((other) => other.name.name === name)) report(diagnose("nameTaken", span, name));
      else fields.push(field);
    }
    info.fields = fields;

    const methods = new Map(info.parent?.methods);
    const own = new Set<string>();
    for (const node of info.node.methods) {
      const name = methodName(node.name.name);
      if (own.has(name) || fields.some((field) => field.name.name === name)) {
        report(diagnose("nameTaken", node.name.span, node.name.name));
      }
      own.add(name);
      const fieldNames = new Set(fields.map((field) => field.name.name));
      methods.set(name, { name: node.name.name, node, owner: info, variables: variablesOf(node).difference(fieldNames) });
    }
    info.methods = methods;
  };
  for (const info of classes.values()) finish(info);
}

function assignedIn(body: readonly Statement[]): Set<string> {
  const names = new Set<string>();
  walkStatements(body, (statement) => {
    if (statement.type === "assign" && statement.target.type === "name") names.add(statement.target.name);
    if (statement.type === "for") for (const { name } of statement.names) names.add(name);
  });
  return names;
}

const variablesOf = ({ parameters, body }: FunctionNode): Set<string> =>
  new Set([...parameters.map(({ name }) => name), ...assignedIn(body)]);

/** Calls `visit` for every expression that is read, however deep inside another one. */
export function forEachExpression(body: readonly Statement[], visit: (expression: Expression) => void): void {
  const visitAll = (expression: Expression) => {
    visit(expression);
    childrenOf(expression).forEach(visitAll);
  };
  walkStatements(body, (statement) => {
    for (const expression of expressionsOf(statement)) {
      // The name on the left of = is given a value, not read.
      const isTarget = statement.type === "assign" && expression === statement.target;
      if (isTarget && expression.type === "name") continue;
      visitAll(expression);
    }
  });
}

function checkAssignments(
  body: readonly Statement[],
  where: Surroundings,
  scope: Scope,
  report: (diagnostic: Diagnostic) => void,
): void {
  const check = ({ name, span }: Identifier, isLoop: boolean) => {
    const isField = typeof where === "object" && where.owner?.fields.some((field) => field.name.name === name);
    const isMethod = typeof where === "object" && where.owner?.methods.has(name);
    if (isField && isLoop) report(diagnose("nameIsField", span, name));
    else if (findBuiltin(name) !== undefined) report(diagnose("nameIsBuiltin", span, name));
    else if (scope.functions.has(name) || scope.classes.has(name) || isMethod) report(diagnose("nameTaken", span, name));
  };
  walkStatements(body, (statement) => {
    if (statement.type === "assign" && statement.target.type === "name") check(statement.target, false);
    if (statement.type === "for") for (const name of statement.names) check(name, true);
  });
}

function checkParameters({ node, owner }: FunctionInfo, report: (diagnostic: Diagnostic) => void): void {
  const seen = new Set<string>();
  for (const { name, span } of node.parameters) {
    if (findBuiltin(name) !== undefined) report(diagnose("nameIsBuiltin", span, name));
    else if (seen.has(name)) report(diagnose("nameTaken", span, name));
    else if (owner?.fields.some((field) => field.name.name === name)) report(diagnose("nameIsField", span, name));
    seen.add(name);
  }
}

/** Checks that `return`, `break` and `continue` are used where they can work. */
function checkJumps(body: readonly Statement[], where: Surroundings, report: (diagnostic: Diagnostic) => void): void {
  const check = (statements: readonly Statement[], inLoop: boolean, inTogether: boolean): void => {
    for (const statement of statements) {
      if (statement.type === "return") {
        if (typeof where !== "object") report(diagnose("returnOutside", statement.span));
        else if (inTogether) report(diagnose("jumpOutOfTogether", statement.span, "return"));
      } else if ((statement.type === "break" || statement.type === "continue") && !inLoop) {
        report(diagnose(inTogether ? "jumpOutOfTogether" : "jumpOutside", statement.span, statement.type));
      } else if (statement.type === "if") {
        check(statement.then, inLoop, inTogether);
        check(statement.otherwise, inLoop, inTogether);
      } else if (statement.type === "together") {
        check(statement.body, false, true);
      } else if ("body" in statement) {
        check(statement.body, true, inTogether);
      }
    }
  };
  check(body, false, false);
}

function warnAboutUnused(
  body: readonly Statement[],
  read: ReadonlySet<string>,
  where: Surroundings,
  scope: Scope,
  report: (diagnostic: Diagnostic) => void,
): void {
  const warned = new Set<string>();
  walkStatements(body, (statement) => {
    if (statement.type !== "assign" || statement.target.type !== "name") return;
    const { name, span } = statement.target;
    if (read.has(name) || warned.has(name) || lookUp(name, where, scope)?.type !== "variable") return;
    warned.add(name);
    const similar = closest(name, read);
    report(similar ? diagnose("unusedSimilar", span, name, similar) : diagnose("unusedVariable", span, name));
  });
}

function explainUnknown(name: string, span: Identifier["span"], where: Surroundings, scope: Scope): Diagnostic {
  if (name === "None" || name === "null") return diagnose("noNone", span);
  if (name === "self" || name === "this") return diagnose("noSelf", span);
  const habit = HABITS.get(name);
  if (habit !== undefined) return diagnose("useInstead", span, name, habit);

  const visible = new Set([...scope.variables, ...scope.functions.keys(), ...scope.classes.keys()]);
  if (typeof where === "object") {
    for (const variable of where.variables) visible.add(variable);
    for (const field of where.owner?.fields ?? []) visible.add(field.name.name);
    for (const method of where.owner?.methods.values() ?? []) visible.add(method.name);
  }
  const similar = closest(name, visible) ?? closest(name, BUILTIN_NAMES);
  return similar ? diagnose("similarName", span, name, similar) : diagnose("unknownName", span, name);
}

const BUILTIN_NAMES = ["print", "input", "input_number", "len", "sum", "pause", "Number", "Text"];
