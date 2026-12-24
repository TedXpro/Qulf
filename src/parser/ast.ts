import type { Span } from "../diagnostics/source.ts";

/** A whole program: its definitions, and the statements that run from top to bottom. */
export interface Program {
  readonly functions: readonly FunctionNode[];
  readonly classes: readonly ClassNode[];
  readonly body: readonly Statement[];
}

/** A name where something is defined or mentioned, and where it is written. */
export interface Identifier {
  readonly name: string;
  readonly span: Span;
}

export interface FunctionNode {
  readonly type: "function";
  readonly name: Identifier;
  readonly parameters: readonly Identifier[];
  readonly body: readonly Statement[];
}

export interface ClassNode {
  readonly type: "class";
  readonly name: Identifier;
  readonly parent: Identifier | undefined;
  readonly fields: readonly FieldNode[];
  readonly methods: readonly FunctionNode[];
}

export interface FieldNode {
  readonly name: Identifier;
  /** The starting value. Without one, the value is given when creating an object. */
  readonly value: Expression | undefined;
}

export type ArithmeticOperator = "+" | "-" | "*" | "/" | "//" | "%";
export type ComparisonOperator = "==" | "!=" | "<" | "<=" | ">" | ">=" | "is" | "is not" | "in" | "not in";

export type Statement =
  | AssignStatement
  | IfStatement
  | WhileStatement
  | ForStatement
  | RepeatStatement
  | TogetherStatement
  | ReturnStatement
  | { readonly type: "expression"; readonly span: Span; readonly value: Expression }
  | { readonly type: "break" | "continue" | "pass"; readonly span: Span };

export interface AssignStatement {
  readonly type: "assign";
  readonly span: Span;
  readonly target: Target;
  /** For `total += 5`, the operator is "+". */
  readonly operator: ArithmeticOperator | undefined;
  readonly value: Expression;
}

export interface IfStatement {
  readonly type: "if";
  readonly span: Span;
  readonly condition: Expression;
  readonly then: readonly Statement[];
  /** The `else` block. An `elif` is an `if` inside it. */
  readonly otherwise: readonly Statement[];
}

export interface WhileStatement {
  readonly type: "while";
  readonly span: Span;
  readonly condition: Expression;
  readonly body: readonly Statement[];
}

export interface ForStatement {
  readonly type: "for";
  readonly span: Span;
  readonly names: readonly Identifier[];
  /** What to go through, or the first number of a range. */
  readonly source: Expression;
  /** The last number of a range. */
  readonly end: Expression | undefined;
  readonly body: readonly Statement[];
}

export interface RepeatStatement {
  readonly type: "repeat";
  readonly span: Span;
  readonly count: Expression;
  readonly body: readonly Statement[];
}

export interface TogetherStatement {
  readonly type: "together";
  readonly span: Span;
  readonly body: readonly Statement[];
}

export interface ReturnStatement {
  readonly type: "return";
  readonly span: Span;
  readonly value: Expression | undefined;
}

/** The things that can be given a value. */
export type Target = NameExpression | IndexExpression | MemberExpression;

export type Expression =
  | Target
  | NumberExpression
  | TextExpression
  | BoolExpression
  | ListExpression
  | DictionaryExpression
  | UnaryExpression
  | ArithmeticExpression
  | ComparisonExpression
  | LogicExpression
  | CallExpression;

export interface NameExpression {
  readonly type: "name";
  readonly span: Span;
  readonly name: string;
}

export interface NumberExpression {
  readonly type: "number";
  readonly span: Span;
  readonly value: number;
  readonly isWhole: boolean;
}

export interface TextExpression {
  readonly type: "text";
  readonly span: Span;
  /** Plain pieces, and the expressions between { and }. */
  readonly parts: readonly (string | Expression)[];
}

export interface BoolExpression {
  readonly type: "bool";
  readonly span: Span;
  readonly value: boolean;
}

export interface ListExpression {
  readonly type: "list";
  readonly span: Span;
  readonly items: readonly Expression[];
}

export interface DictionaryExpression {
  readonly type: "dictionary";
  readonly span: Span;
  readonly entries: readonly { readonly key: Expression; readonly value: Expression }[];
}

export interface UnaryExpression {
  readonly type: "unary";
  readonly span: Span;
  readonly operator: "-" | "not";
  readonly operand: Expression;
}

export interface ArithmeticExpression {
  readonly type: "arithmetic";
  readonly span: Span;
  readonly operator: ArithmeticOperator;
  readonly left: Expression;
  readonly right: Expression;
}

export interface ComparisonExpression {
  readonly type: "comparison";
  readonly span: Span;
  readonly operator: ComparisonOperator;
  readonly left: Expression;
  readonly right: Expression;
}

export interface LogicExpression {
  readonly type: "logic";
  readonly span: Span;
  readonly operator: "and" | "or";
  readonly left: Expression;
  readonly right: Expression;
}

export interface CallExpression {
  readonly type: "call";
  readonly span: Span;
  readonly callee: Expression;
  readonly arguments: readonly Expression[];
}

export interface IndexExpression {
  readonly type: "index";
  readonly span: Span;
  readonly object: Expression;
  readonly index: Expression;
}

export interface MemberExpression {
  readonly type: "member";
  readonly span: Span;
  readonly object: Expression;
  readonly member: Identifier;
}

/** Calls `visit` for every statement in a block, including the ones inside other statements. */
export function walkStatements(body: readonly Statement[], visit: (statement: Statement) => void): void {
  for (const statement of body) {
    visit(statement);
    if (statement.type === "if") {
      walkStatements(statement.then, visit);
      walkStatements(statement.otherwise, visit);
    } else if ("body" in statement) {
      walkStatements(statement.body, visit);
    }
  }
}

/** The expressions that belong directly to a statement, in the order they are worked out. */
export function expressionsOf(statement: Statement): readonly Expression[] {
  switch (statement.type) {
    case "assign":
      return [statement.target, statement.value];
    case "if":
    case "while":
      return [statement.condition];
    case "for":
      return statement.end ? [statement.source, statement.end] : [statement.source];
    case "repeat":
      return [statement.count];
    case "return":
      return statement.value ? [statement.value] : [];
    case "expression":
      return [statement.value];
    default:
      return [];
  }
}

/** The expressions directly inside another expression. */
export function childrenOf(expression: Expression): readonly Expression[] {
  switch (expression.type) {
    case "text":
      return expression.parts.filter((part) => typeof part !== "string");
    case "list":
      return expression.items;
    case "dictionary":
      return expression.entries.flatMap(({ key, value }) => [key, value]);
    case "unary":
      return [expression.operand];
    case "arithmetic":
    case "comparison":
    case "logic":
      return [expression.left, expression.right];
    case "call":
      return [expression.callee, ...expression.arguments];
    case "index":
      return [expression.object, expression.index];
    case "member":
      return [expression.object];
    default:
      return [];
  }
}
