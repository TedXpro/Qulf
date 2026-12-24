import { diagnose, type Diagnostic } from "../diagnostics/diagnostic.ts";
import type { Span } from "../diagnostics/source.ts";
import { KEYWORDS, findBuiltin } from "../language/vocabulary.ts";
import type { Token, TokenKind } from "../lexer/token.ts";
import type {
  ArithmeticOperator,
  ClassNode,
  ComparisonOperator,
  Expression,
  FieldNode,
  FunctionNode,
  Identifier,
  Program,
  Statement,
  Target,
} from "./ast.ts";

export interface ParseResult {
  readonly program: Program;
  readonly diagnostics: readonly Diagnostic[];
}

/**
 * Phase 2: checks that the tokens follow the grammar, and builds a tree that
 * shows how they belong together.
 *
 * There is one method for each rule in docs/GRAMMAR.md, and each decides what
 * to do by looking only at the next token. After a mistake, the parser
 * continues with the next statement, so that several can be reported at once.
 */
export function parse(tokens: readonly Token[], text: string): ParseResult {
  const diagnostics: Diagnostic[] = [];
  const program = new Parser(tokens, text, diagnostics).program();
  return { program, diagnostics };
}

/** Thrown to leave a statement that has a mistake. It never leaves this file. */
class Mistake extends Error {
  readonly diagnostic: Diagnostic;

  constructor(diagnostic: Diagnostic) {
    super(diagnostic.id);
    this.diagnostic = diagnostic;
  }
}

const LARGEST_WHOLE = 2_147_483_647;

/** The words other languages use to define a function. */
const FUNCTION_WORDS = new Set(["def", "func", "function"]);

const ASSIGNMENTS: ReadonlyMap<TokenKind, ArithmeticOperator | undefined> = new Map<
  TokenKind,
  ArithmeticOperator | undefined
>([
  ["=", undefined],
  ["+=", "+"],
  ["-=", "-"],
  ["*=", "*"],
  ["/=", "/"],
]);

const isKeyword = (kind: TokenKind): boolean => kind in KEYWORDS;

class Parser {
  readonly #tokens: readonly Token[];
  readonly #text: string;
  readonly #diagnostics: Diagnostic[];
  #index = 0;

  constructor(tokens: readonly Token[], text: string, diagnostics: Diagnostic[]) {
    this.#tokens = tokens;
    this.#text = text;
    this.#diagnostics = diagnostics;
  }

  // -------------------------------------------------------------- program

  program(): Program {
    const functions: FunctionNode[] = [];
    const classes: ClassNode[] = [];
    const body: Statement[] = [];

    while (!this.#at("EOF")) {
      if (this.#at("INDENT")) {
        this.#report(diagnose("unexpectedIndent", this.#next().span));
        this.#statementsUntilDedent(body);
        continue;
      }
      this.#recovering(() => {
        if (this.#at("fn")) functions.push(this.#function());
        else if (this.#at("class")) classes.push(this.#class());
        else body.push(this.#statement());
      });
    }
    return { functions, classes, body };
  }

  #function(): FunctionNode {
    this.#expect("fn");
    const name = this.#identifier();
    const parameters: Identifier[] = [];
    this.#expect("(");
    while (!this.#at(")")) {
      parameters.push(this.#identifier());
      if (!this.#at(",")) break;
      this.#next();
    }
    this.#expect(")");
    return { type: "function", name, parameters, body: this.#block() };
  }

  #class(): ClassNode {
    this.#expect("class");
    const name = this.#identifier();
    let parent: Identifier | undefined;
    if (this.#at("(")) {
      this.#next();
      parent = this.#identifier();
      this.#expect(")");
    }

    const fields: FieldNode[] = [];
    const methods: FunctionNode[] = [];
    if (!this.#startBlock()) return { type: "class", name, parent, fields, methods };
    while (!this.#at("DEDENT")) {
      if (this.#at("INDENT")) {
        this.#report(diagnose("unexpectedIndent", this.#peek.span));
        this.#skipBlock();
        continue;
      }
      this.#recovering(() => {
        if (this.#at("fn")) {
          methods.push(this.#function());
          return;
        }
        if (this.#at("pass")) this.#next();
        else fields.push(this.#field());
        this.#endOfLine();
      });
    }
    this.#next();
    return { type: "class", name, parent, fields, methods };
  }

  #field(): FieldNode {
    const name = this.#identifier();
    if (!this.#at("=")) return { name, value: undefined };
    this.#next();
    return { name, value: this.#expression() };
  }

  // ----------------------------------------------------------- statements

  #block(): Statement[] {
    const body: Statement[] = [];
    if (this.#startBlock()) this.#statementsUntilDedent(body);
    return body;
  }

  /** Reads `:`, the end of the line and the indentation. False if there is no block. */
  #startBlock(): boolean {
    if (this.#at(":")) this.#next();
    else if (this.#at("NEWLINE")) this.#report(diagnose("missingColon", this.#endOfPrevious()));
    else throw this.#unexpected();

    if (!this.#at("NEWLINE")) throw new Mistake(diagnose("blockOnSameLine", this.#restOfLine()));
    this.#next();
    if (!this.#at("INDENT")) {
      const colon = this.#tokens[this.#index - 2]!;
      this.#report(diagnose("missingBlock", colon.span));
      return false;
    }
    this.#next();
    return true;
  }

  /** Reads the statements of a block, up to and including the DEDENT that ends it. */
  #statementsUntilDedent(body: Statement[]): void {
    while (!this.#at("DEDENT")) {
      if (this.#at("INDENT")) {
        this.#report(diagnose("unexpectedIndent", this.#next().span));
        this.#statementsUntilDedent(body);
        continue;
      }
      this.#recovering(() => body.push(this.#statement()));
    }
    this.#next();
  }

  #statement(): Statement {
    const start = this.#peek.span.start;
    // `repeat = 5`: reading it as a name explains why it cannot be one.
    if (isKeyword(this.#kind) && this.#tokens[this.#index + 1]?.kind === "=") this.#identifier();
    switch (this.#kind) {
      case "if":
        return this.#if();
      case "while": {
        this.#next();
        const condition = this.#expression();
        return { type: "while", condition, body: this.#block(), span: this.#spanFrom(start) };
      }
      case "for":
        return this.#for();
      case "repeat": {
        this.#next();
        const count = this.#expression();
        this.#expect("times");
        return { type: "repeat", count, body: this.#block(), span: this.#spanFrom(start) };
      }
      case "together":
        this.#next();
        return { type: "together", body: this.#block(), span: this.#spanFrom(start) };
      case "elif":
      case "else":
        throw new Mistake(diagnose("withoutIf", this.#peek.span, this.#written(this.#peek)));
      case "fn":
      case "class":
        throw new Mistake(diagnose("definitionInside", this.#peek.span));
      default: {
        const statement = this.#simple();
        this.#endOfLine();
        return statement;
      }
    }
  }

  #if(): Statement {
    const start = this.#next().span.start;
    const condition = this.#expression();
    const then = this.#block();
    return { type: "if", condition, then, otherwise: this.#otherwise(), span: this.#spanFrom(start) };
  }

  #otherwise(): Statement[] {
    if (this.#at("elif")) return [this.#if()];
    if (!this.#at("else")) return [];
    const word = this.#next();
    if (this.#at("if")) {
      const span = { start: word.span.start, end: this.#peek.span.end };
      this.#report(diagnose("useInstead", span, this.#text.slice(span.start, span.end), "elif"));
      return [this.#if()];
    }
    return this.#block();
  }

  #for(): Statement {
    const start = this.#next().span.start;
    const names = [this.#identifier()];
    if (this.#at(",")) {
      this.#next();
      names.push(this.#identifier());
    }
    this.#expect("in");
    const source = this.#expression();
    let end: Expression | undefined;
    if (this.#at("to")) {
      this.#next();
      end = this.#expression();
    }
    return { type: "for", names, source, end, body: this.#block(), span: this.#spanFrom(start) };
  }

  #simple(): Statement {
    const start = this.#peek.span.start;
    if (this.#kind === "break" || this.#kind === "continue" || this.#kind === "pass") {
      return { type: this.#kind, span: this.#next().span };
    }
    if (this.#at("return")) {
      this.#next();
      const value = this.#at("NEWLINE") ? undefined : this.#expression();
      return { type: "return", value, span: this.#spanFrom(start) };
    }

    const expression = this.#expression();
    if (!ASSIGNMENTS.has(this.#kind)) {
      this.#explainLeftover(expression);
      return { type: "expression", value: expression, span: expression.span };
    }
    const operator = ASSIGNMENTS.get(this.#next().kind);
    const target = this.#asTarget(expression);
    const value = this.#expression();
    return { type: "assign", target, operator, value, span: this.#spanFrom(start) };
  }

  /** Assignments are read as an expression first. This checks that it can be given a value. */
  #asTarget(expression: Expression): Target {
    if (expression.type === "name" || expression.type === "index" || expression.type === "member") return expression;
    throw new Mistake(diagnose("cannotAssign", expression.span));
  }

  /** Recognises habits from other languages, such as `print "hi"`. */
  #explainLeftover(expression: Expression): void {
    if (this.#at("NEWLINE") || expression.type !== "name") return;
    const word = expression.name;
    if (FUNCTION_WORDS.has(word)) throw new Mistake(diagnose("useInstead", expression.span, word, "fn"));
    if (word === "import" || word === "from") throw new Mistake(diagnose("noImport", expression.span));
    if (findBuiltin(word) !== undefined && !this.#at("=")) {
      throw new Mistake(diagnose("missingBrackets", expression.span, word));
    }
  }

  // ---------------------------------------------------------- expressions

  #expression(): Expression {
    let left = this.#andTest();
    while (this.#at("or")) {
      this.#next();
      const right = this.#andTest();
      left = { type: "logic", operator: "or", left, right, span: this.#between(left, right) };
    }
    return left;
  }

  #andTest(): Expression {
    let left = this.#notTest();
    while (this.#at("and")) {
      this.#next();
      const right = this.#notTest();
      left = { type: "logic", operator: "and", left, right, span: this.#between(left, right) };
    }
    return left;
  }

  #notTest(): Expression {
    if (!this.#at("not")) return this.#comparison();
    const start = this.#next().span.start;
    const operand = this.#notTest();
    return { type: "unary", operator: "not", operand, span: this.#spanFrom(start) };
  }

  #comparison(): Expression {
    const left = this.#sum();
    const operator = this.#comparisonOperator();
    if (operator === undefined) return left;
    const right = this.#sum();
    const span = this.#between(left, right);

    const second = this.#comparisonOperator();
    if (second !== undefined) throw new Mistake(diagnose("chainedComparison", this.#spanFrom(span.start)));
    return { type: "comparison", operator, left, right, span };
  }

  #comparisonOperator(): ComparisonOperator | undefined {
    const kind = this.#kind;
    switch (kind) {
      case "==":
      case "!=":
      case "<":
      case "<=":
      case ">":
      case ">=":
      case "in":
        this.#next();
        return kind;
      case "is":
        this.#next();
        if (!this.#at("not")) return "is";
        this.#next();
        return "is not";
      case "not":
        this.#next();
        this.#expect("in");
        return "not in";
      default:
        return undefined;
    }
  }

  #sum(): Expression {
    let left = this.#product();
    while (this.#kind === "+" || this.#kind === "-") {
      const operator = this.#kind;
      this.#next();
      const right = this.#product();
      left = { type: "arithmetic", operator, left, right, span: this.#between(left, right) };
    }
    return left;
  }

  #product(): Expression {
    let left = this.#unary();
    while (this.#kind === "*" || this.#kind === "/" || this.#kind === "//" || this.#kind === "%") {
      const operator = this.#kind;
      this.#next();
      const right = this.#unary();
      left = { type: "arithmetic", operator, left, right, span: this.#between(left, right) };
    }
    return left;
  }

  #unary(): Expression {
    if (!this.#at("-")) return this.#postfix();
    const start = this.#next().span.start;

    // -2147483648 is allowed, although 2147483648 by itself is too large.
    const number = this.#peek;
    if (number.kind === "WHOLE" && number.value === LARGEST_WHOLE + 1) {
      this.#next();
      return { type: "number", value: -number.value, isWhole: true, span: this.#spanFrom(start) };
    }
    const operand = this.#unary();
    return { type: "unary", operator: "-", operand, span: this.#spanFrom(start) };
  }

  #postfix(): Expression {
    let expression = this.#primary();
    while (true) {
      const start = expression.span.start;
      if (this.#at("(")) {
        this.#next();
        const items = this.#items(")");
        expression = { type: "call", callee: expression, arguments: items, span: this.#spanFrom(start) };
      } else if (this.#at("[")) {
        this.#next();
        const index = this.#expression();
        this.#expect("]");
        expression = { type: "index", object: expression, index, span: this.#spanFrom(start) };
      } else if (this.#at(".")) {
        this.#next();
        const member = this.#identifier();
        expression = { type: "member", object: expression, member, span: this.#spanFrom(start) };
      } else {
        return expression;
      }
    }
  }

  #primary(): Expression {
    const token = this.#peek;
    const { span } = token;
    switch (token.kind) {
      case "WHOLE":
      case "DECIMAL":
        this.#next();
        if (token.kind === "WHOLE" && token.value > LARGEST_WHOLE) {
          this.#report(diagnose("wholeTooLarge", span, this.#written(token)));
        }
        return { type: "number", value: token.value, isWhole: token.kind === "WHOLE", span };
      case "TEXT":
        this.#next();
        return { type: "text", span, parts: this.#textParts(token) };
      case "true":
      case "false":
        this.#next();
        return { type: "bool", value: token.kind === "true", span };
      case "NAME": {
        this.#next();
        const isPrefix = this.#at("TEXT") && this.#peek.span.start === span.end;
        if (isPrefix && /^[fbr]$/i.test(token.name)) throw new Mistake(diagnose("textPrefix", span, token.name));
        return { type: "name", name: token.name, span };
      }
      case "(": {
        this.#next();
        const inner = this.#expression();
        this.#expect(")");
        return inner;
      }
      case "[":
        this.#next();
        return { type: "list", items: this.#items("]"), span: this.#spanFrom(span.start) };
      case "{":
        return this.#dictionary();
      default:
        if (isKeyword(token.kind)) throw new Mistake(diagnose("reservedWord", span, this.#written(token)));
        throw new Mistake(diagnose("missingValue", span));
    }
  }

  /** Reads values separated by commas, up to and including the closing bracket. */
  #items(closing: ")" | "]"): Expression[] {
    const items: Expression[] = [];
    while (!this.#at(closing)) {
      items.push(this.#expression());
      if (!this.#at(",")) break;
      this.#next();
    }
    this.#expect(closing);
    return items;
  }

  #dictionary(): Expression {
    const start = this.#expect("{").span.start;
    const entries: { key: Expression; value: Expression }[] = [];
    while (!this.#at("}")) {
      const key = this.#expression();
      this.#expect(":");
      entries.push({ key, value: this.#expression() });
      if (!this.#at(",")) break;
      this.#next();
    }
    this.#expect("}");
    return { type: "dictionary", entries, span: this.#spanFrom(start) };
  }

  #textParts(token: Token & { kind: "TEXT" }): (string | Expression)[] {
    return token.parts.map((part) => {
      if (part.type === "plain") return part.value;
      // The tokens between { and } are a small program of their own.
      const end = { start: part.span.end - 1, end: part.span.end };
      const inner = new Parser([...part.tokens, { kind: "EOF", span: end }], this.#text, this.#diagnostics);
      const expression = inner.#expression();
      if (!inner.#at("EOF")) throw inner.#unexpected();
      return expression;
    });
  }

  // -------------------------------------------------------------- helpers

  get #peek(): Token {
    return this.#tokens[this.#index]!;
  }

  get #kind(): TokenKind {
    return this.#peek.kind;
  }

  #at(kind: TokenKind): boolean {
    return this.#peek.kind === kind;
  }

  /** Returns the next token and moves past it. The final EOF is never passed. */
  #next(): Token {
    const token = this.#peek;
    if (token.kind !== "EOF") this.#index += 1;
    return token;
  }

  #expect(kind: TokenKind): Token {
    if (!this.#at(kind)) throw this.#unexpected(kind);
    return this.#next();
  }

  #identifier(): Identifier {
    const token = this.#peek;
    if (token.kind === "NAME") {
      this.#next();
      return { name: token.name, span: token.span };
    }
    const id = isKeyword(token.kind) ? "reservedWord" : "missingName";
    throw new Mistake(diagnose(id, token.span, this.#written(token)));
  }

  #endOfLine(): void {
    if (!this.#at("NEWLINE")) throw this.#unexpected();
    this.#next();
  }

  /** Explains why the next token cannot be here. */
  #unexpected(expected?: TokenKind): Mistake {
    const { kind, span } = this.#peek;
    const isLineEnd = kind === "NEWLINE" || kind === "EOF" || kind === "INDENT" || kind === "DEDENT";
    // A forgotten word is clear. A forgotten sign could also be something else.
    if (expected && (isLineEnd || isKeyword(expected))) return new Mistake(diagnose("missingSymbol", span, expected));
    if (kind === "=") return new Mistake(diagnose("useDoubleEquals", span));
    if (isLineEnd) return new Mistake(diagnose("missingValue", span));
    return new Mistake(diagnose("unexpected", span, this.#written(this.#peek)));
  }

  /** Runs `read`. If it finds a mistake, reports it and moves to the next statement. */
  #recovering(read: () => void): void {
    try {
      read();
    } catch (error) {
      if (!(error instanceof Mistake)) throw error;
      this.#report(error.diagnostic);
      while (!this.#at("NEWLINE") && !this.#at("DEDENT") && !this.#at("EOF")) this.#next();
      if (!this.#at("NEWLINE")) return;
      this.#next();
      this.#skipBlock(); // the one that belonged to the statement
    }
  }

  /** Moves past an indented block, if there is one here. */
  #skipBlock(): void {
    let depth = 0;
    while (this.#at("INDENT") || depth > 0) {
      if (this.#at("INDENT")) depth += 1;
      if (this.#at("DEDENT")) depth -= 1;
      this.#next();
    }
  }

  #report(diagnostic: Diagnostic): void {
    this.#diagnostics.push(diagnostic);
  }

  #written(token: Token): string {
    return this.#text.slice(token.span.start, token.span.end);
  }

  #spanFrom(start: number): Span {
    return { start, end: this.#tokens[this.#index - 1]?.span.end ?? start };
  }

  #between(left: Expression, right: Expression): Span {
    return { start: left.span.start, end: right.span.end };
  }

  #endOfPrevious(): Span {
    const { end } = this.#tokens[this.#index - 1]!.span;
    return { start: end, end };
  }

  #restOfLine(): Span {
    const { start } = this.#peek.span;
    let last = this.#index;
    while (this.#tokens[last + 1] !== undefined && this.#tokens[last]!.kind !== "NEWLINE") last += 1;
    return { start, end: this.#tokens[last]!.span.start };
  }
}
