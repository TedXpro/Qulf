import { diagnose, type Diagnostic } from "../diagnostics/diagnostic.ts";
import type { Span } from "../diagnostics/source.ts";
import { findKeyword, type Keyword } from "../language/vocabulary.ts";
import { SYMBOLS, type LayoutKind, type TextPart, type Token } from "./token.ts";

export interface LexResult {
  readonly tokens: readonly Token[];
  /** Mistakes, in the order they appear in the program. */
  readonly diagnostics: readonly Diagnostic[];
}

/**
 * Phase 1: turns the text of a program into tokens.
 *
 * It always reaches the end of the program. After a mistake it carries on as
 * sensibly as it can, so that several mistakes can be reported at once.
 */
export function lex(text: string): LexResult {
  return new Lexer(text).run();
}

// Each pattern describes a regular language, and `match` below is the finite
// automaton that recognises it. The `y` flag means "exactly at this position".
const SPACES = /[ \t\r\u00A0]+/y;
const INDENTATION = /[ \t\u00A0]*/y;
const COMMENT = /#[^\n]*/y;
const BLANK_LINE = /[ \t\r\u00A0]*(?:#[^\n]*)?(?:\n|$)/y;
const WORD = /[\p{L}_][\p{L}\p{M}\p{Nd}_]*/uy;
const NUMBER = /[0-9]+(?:\.[0-9]+)*/y;
const POINT_AND_DIGITS = /\.[0-9]+/y;
const ETHIOPIC_NUMBER = /[\u1369-\u137C]+/y;
const REST_OF_LINE = /[^\r\n]*/y;

const LARGEST_WHOLE = 2_147_483_647;
const TAB_WIDTH = 4;

/** What a backslash and a letter mean inside text. */
const ESCAPES: ReadonlyMap<string, string> = new Map([
  ["n", "\n"],
  ["t", "\t"],
  ['"', '"'],
  ["\\", "\\"],
]);

/** The quotes a text can start with, and the one that ends it. Only the first is correct. */
const QUOTES: ReadonlyMap<string, string> = new Map([
  ['"', '"'],
  ["'", "'"],
  ["“", "”"],
  ["‘", "’"],
  ["«", "»"],
]);

/** Things people may type out of habit, and what Qulf uses for them. Longer ones come first. */
const HABITS: ReadonlyArray<readonly [found: string, replacement: string]> = [
  ["&&", "and"],
  ["||", "or"],
  ["&", "and"],
  ["|", "or"],
  ["!", "not"],
  ["×", "*"],
  ["÷", "/"],
  ["−", "-"],
  ["–", "-"],
  ["≠", "!="],
  ["≤", "<="],
  ["≥", ">="],
  ["፣", ","],
  ["፡", ":"],
  ["፦", ":"],
];

/** Marks that people may use to end a statement. */
const STATEMENT_ENDS = new Set([";", "፤", "።"]);

const CLOSING = { "(": ")", "[": "]", "{": "}" } as const;
type OpeningBracket = keyof typeof CLOSING;

/** Keywords that can only begin a statement, so they never appear inside brackets. */
const STATEMENT_STARTS: ReadonlySet<Keyword> = new Set<Keyword>([
  "fn", "class", "together", "if", "elif", "else", "while", "for",
  "repeat", "return", "break", "continue", "pass",
]);

class Lexer {
  readonly #text: string;
  readonly #tokens: Token[] = [];
  readonly #diagnostics: Diagnostic[] = [];
  #position = 0;

  /**
   * The indentation of every block that is still open. This stack is what a
   * finite automaton does not have, and why indentation needs more than one.
   */
  readonly #indentation: number[] = [0];
  #indentCharacter: "tab" | "space" | undefined;
  #reportedMixedIndentation = false;

  /** The brackets that are still open. Inside them, line ends mean nothing. */
  #brackets: { readonly symbol: OpeningBracket; readonly start: number }[] = [];

  /** How many { } pieces of text we are inside. */
  #codeDepth = 0;

  constructor(text: string) {
    this.#text = text;
  }

  run(): LexResult {
    if (this.#text.startsWith("\uFEFF")) this.#position = 1; // a mark some editors put at the start of a file

    while (!this.#atEnd()) {
      if (this.#match(BLANK_LINE)) continue;
      this.#readIndentation();
      this.#readStatementLine();
    }

    while (this.#indentation.length > 1) {
      this.#indentation.pop();
      this.#addLayout("DEDENT");
    }
    this.#addLayout("EOF");

    return {
      tokens: this.#tokens,
      diagnostics: this.#diagnostics.sort((a, b) => a.span.start - b.span.start),
    };
  }

  // ---------------------------------------------------------------- lines

  /** Compares the start of a line with the open blocks, and opens or closes blocks. */
  #readIndentation(): void {
    const start = this.#position;
    const spaces = this.#match(INDENTATION) ?? "";
    const span = this.#spanFrom(start);
    this.#checkIndentCharacter(spaces, span);

    let width = 0;
    for (const character of spaces) width += character === "\t" ? TAB_WIDTH : 1;

    if (width > this.#indentation.at(-1)!) {
      this.#indentation.push(width);
      this.#tokens.push({ kind: "INDENT", span });
      return;
    }
    while (width < this.#indentation.at(-1)!) {
      if (width > this.#indentation.at(-2)!) {
        // Between two levels. Treat the inner block as if it had started here,
        // so the lines that follow are not reported as well.
        this.#report(diagnose("unalignedLine", span));
        this.#indentation[this.#indentation.length - 1] = width;
        return;
      }
      this.#indentation.pop();
      this.#addLayout("DEDENT");
    }
  }

  #checkIndentCharacter(spaces: string, span: Span): void {
    if (spaces === "" || this.#reportedMixedIndentation) return;
    const hasTab = spaces.includes("\t");
    const hasSpace = /[^\t]/.test(spaces);
    this.#indentCharacter ??= hasTab ? "tab" : "space";
    if ((hasTab && hasSpace) || hasTab !== (this.#indentCharacter === "tab")) {
      this.#report(diagnose("mixedIndentation", span));
      this.#reportedMixedIndentation = true;
    }
  }

  /** Reads one statement, which can cover several lines if it has open brackets. */
  #readStatementLine(): void {
    while (true) {
      this.#match(SPACES);
      this.#match(COMMENT);
      if (this.#atEnd()) break;

      if (this.#peek() !== "\n") {
        this.#readToken(this.#tokens);
        continue;
      }
      if (this.#brackets.length === 0) break;
      this.#position += 1;
      if (this.#atStatementStart()) {
        // A new statement cannot begin inside brackets, so one was left open.
        this.#position -= 1;
        break;
      }
    }

    this.#reportUnclosed(this.#brackets.splice(0));
    this.#addNewline();
    if (!this.#atEnd()) this.#position += 1;
  }

  #atStatementStart(): boolean {
    const start = this.#position;
    this.#match(SPACES);
    const word = this.#match(WORD);
    this.#position = start;
    const keyword = word === undefined ? undefined : findKeyword(word);
    return keyword !== undefined && STATEMENT_STARTS.has(keyword);
  }

  /** Ends the line, unless it held nothing but mistakes. */
  #addNewline(): void {
    const last = this.#tokens.at(-1)?.kind;
    if (last !== undefined && last !== "NEWLINE" && last !== "INDENT" && last !== "DEDENT") {
      this.#addLayout("NEWLINE");
    }
  }

  // --------------------------------------------------------------- tokens

  /** Reads one token and adds it to `out`. Always moves forward. */
  #readToken(out: Token[]): void {
    const start = this.#position;
    const character = this.#peek();

    const word = this.#match(WORD);
    if (word !== undefined) {
      const span = this.#spanFrom(start);
      const keyword = findKeyword(word);
      out.push(keyword ? { kind: keyword, span } : { kind: "NAME", span, name: word.normalize("NFC") });
      return;
    }

    const number = this.#match(NUMBER);
    if (number !== undefined) return this.#finishNumber(out, start, number);

    if (QUOTES.has(character)) return this.#readText(out);

    const pointAndDigits = this.#match(POINT_AND_DIGITS);
    if (pointAndDigits !== undefined) {
      const span = this.#spanFrom(start);
      this.#report(diagnose("missingZero", span, pointAndDigits));
      out.push({ kind: "DECIMAL", span, value: Number(pointAndDigits) });
      return;
    }

    const symbol = SYMBOLS.find((candidate) => this.#text.startsWith(candidate, start));
    if (symbol !== undefined) {
      this.#position += symbol.length;
      if (symbol === "(" || symbol === "[" || symbol === "{") this.#brackets.push({ symbol, start });
      if (symbol === ")" || symbol === "]" || symbol === "}") this.#closeBracket(symbol);
      out.push({ kind: symbol, span: this.#spanFrom(start) });
      return;
    }

    this.#readUnknown(start);
  }

  #finishNumber(out: Token[], start: number, number: string): void {
    const word = this.#match(WORD);
    const span = this.#spanFrom(start);

    if (word !== undefined) {
      const isKeyword = findKeyword(word) !== undefined;
      this.#report(isKeyword ? diagnose("missingSpace", span, number, word) : diagnose("nameStartsWithDigit", span));
      return;
    }

    const points = number.split(".").length - 1;
    if (points > 1) {
      this.#report(diagnose("tooManyPoints", span));
      return;
    }

    const value = Number(number);
    // -2147483648 is written as a minus sign and a number that is one too
    // large. Only the parser can see the minus sign, so it checks that case.
    if (points === 0 && value > LARGEST_WHOLE + 1) {
      this.#report(diagnose("wholeTooLarge", span, number));
    }
    out.push({ kind: points === 0 ? "WHOLE" : "DECIMAL", span, value });
  }

  /** Reports something that is not part of the language, and skips it. */
  #readUnknown(start: number): void {
    if (this.#match(ETHIOPIC_NUMBER) !== undefined) {
      this.#report(diagnose("ethiopicNumber", this.#spanFrom(start)));
      return;
    }

    const habit = HABITS.find(([found]) => this.#text.startsWith(found, start));
    if (habit !== undefined) {
      const [found, replacement] = habit;
      this.#position += found.length;
      this.#report(diagnose("useInstead", this.#spanFrom(start), found, replacement));
      return;
    }

    const character = String.fromCodePoint(this.#text.codePointAt(start)!);
    this.#position += character.length;
    const span = this.#spanFrom(start);
    if (STATEMENT_ENDS.has(character)) {
      this.#report(diagnose("oneStatementPerLine", span, character));
      return;
    }
    const isVisible = !/[\p{C}\p{Z}\p{M}]/u.test(character);
    const code = character.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0");
    this.#report(diagnose("unknownCharacter", span, isVisible ? character : `U+${code}`));
  }

  // ------------------------------------------------------------- brackets

  #closeBracket(closing: ")" | "]" | "}"): void {
    const index = this.#brackets.findLastIndex(({ symbol }) => CLOSING[symbol] === closing);
    if (index === -1) return; // nothing to close: the parser explains it better
    const [, ...unclosed] = this.#brackets.splice(index);
    this.#reportUnclosed(unclosed);
  }

  #reportUnclosed(brackets: readonly { symbol: OpeningBracket; start: number }[]): void {
    for (const { symbol, start } of brackets) {
      this.#report(diagnose("unclosedBracket", { start, end: start + 1 }, symbol, CLOSING[symbol]));
    }
  }

  // ----------------------------------------------------------------- text

  /** Reads text, from its opening quote to its closing one. */
  #readText(out: Token[]): void {
    const start = this.#position;
    const quote = this.#peek();
    const closing = QUOTES.get(quote)!;
    this.#position += 1;

    const parts: TextPart[] = [];
    let plain = "";
    let closed = false;
    const finishPlain = () => {
      if (plain !== "") parts.push({ type: "plain", value: plain });
      plain = "";
    };

    while (!closed && !this.#atLineEnd()) {
      const character = this.#peek();
      const pair = this.#text.slice(this.#position, this.#position + 2);

      if (character === closing) {
        this.#position += 1;
        closed = true;
      } else if (character === "\\") {
        plain += this.#readEscape(closing);
      } else if (pair === "{{" || pair === "}}") {
        this.#position += 2;
        plain += character;
      } else if (character === "{") {
        finishPlain();
        const code = this.#readCode(closing);
        if (code !== undefined) parts.push(code);
      } else {
        this.#position += 1;
        if (character === "}") this.#report(diagnose("strayBrace", this.#spanFrom(this.#position - 1)));
        plain += character;
      }
    }
    finishPlain();

    const span = this.#spanFrom(start);
    if (!closed) {
      this.#report(diagnose("unclosedText", span));
      this.#forgetBracketsOnLineOf(start);
    } else if (quote !== '"') {
      this.#report(diagnose("wrongQuotes", span));
    }
    out.push({ kind: "TEXT", span, parts });
  }

  /**
   * Text without a closing quote swallows the rest of its line, including any
   * closing brackets. Those brackets are not a second mistake.
   */
  #forgetBracketsOnLineOf(position: number): void {
    const lineStart = this.#text.lastIndexOf("\n", position) + 1;
    this.#brackets = this.#brackets.filter(({ start }) => start < lineStart);
  }

  /** Reads a backslash and the character after it, and returns what they mean. */
  #readEscape(closing: string): string {
    const start = this.#position;
    this.#position += 1;
    if (this.#atLineEnd()) return "\\"; // the missing quote is reported instead

    const character = String.fromCodePoint(this.#text.codePointAt(this.#position)!);
    this.#position += character.length;
    const meaning = character === closing ? closing : ESCAPES.get(character);
    if (meaning === undefined) {
      this.#report(diagnose("unknownEscape", this.#spanFrom(start), `\\${character}`));
    }
    return meaning ?? character;
  }

  /**
   * Reads the code between { and } inside text. That code can contain text of
   * its own, so this calls `#readToken`, which can call `#readText` again.
   */
  #readCode(closingQuote: string): TextPart | undefined {
    const start = this.#position;
    const outerBrackets = this.#brackets;
    const mistakesBefore = this.#diagnostics.length;
    this.#brackets = [];
    this.#position += 1;
    this.#codeDepth += 1;

    const tokens: Token[] = [];
    let closed = false;
    while (true) {
      this.#match(SPACES);
      if (this.#atLineEnd()) break;
      if (this.#peek() === "}" && !this.#brackets.some(({ symbol }) => symbol === "{")) {
        this.#reportUnclosed(this.#brackets);
        this.#position += 1;
        closed = true;
        break;
      }
      this.#readToken(tokens);
    }

    this.#codeDepth -= 1;
    this.#brackets = outerBrackets;
    const hasNewMistakes = this.#diagnostics.length > mistakesBefore;

    if (closed) {
      const span = this.#spanFrom(start);
      if (tokens.length === 0 && !hasNewMistakes) this.#report(diagnose("emptyBraces", span));
      return { type: "code", tokens, span };
    }

    // The rest of the line was read as code, but it probably was not meant as
    // code. Forget what went wrong there and continue after the text instead.
    // Only the outermost piece goes back, so no line is read over and over.
    this.#diagnostics.length = mistakesBefore;
    this.#report(diagnose("unclosedBrace", { start, end: start + 1 }));
    if (this.#codeDepth === 0) {
      this.#position = start + 1;
      const rest = this.#match(REST_OF_LINE) ?? "";
      const quoteAt = rest.indexOf(closingQuote);
      if (quoteAt !== -1) this.#position = start + 1 + quoteAt;
    }
    return undefined;
  }

  // -------------------------------------------------------------- helpers

  /** Reads `pattern` at the current position, or returns undefined and stays there. */
  #match(pattern: RegExp): string | undefined {
    pattern.lastIndex = this.#position;
    const found = pattern.exec(this.#text)?.[0];
    if (found === undefined) return undefined;
    this.#position += found.length;
    return found;
  }

  #peek(): string {
    return this.#text[this.#position] ?? "";
  }

  #atEnd(): boolean {
    return this.#position >= this.#text.length;
  }

  #atLineEnd(): boolean {
    return this.#atEnd() || this.#peek() === "\n" || this.#text.startsWith("\r\n", this.#position);
  }

  #spanFrom(start: number): Span {
    return { start, end: this.#position };
  }

  #addLayout(kind: LayoutKind): void {
    this.#tokens.push({ kind, span: this.#spanFrom(this.#position) });
  }

  #report(diagnostic: Diagnostic): void {
    this.#diagnostics.push(diagnostic);
  }
}
