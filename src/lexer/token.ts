import type { Span } from "../diagnostics/source.ts";
import type { Keyword } from "../language/vocabulary.ts";

/** Every symbol of the language. Longer ones come first, so `<=` is never read as `<` and `=`. */
export const SYMBOLS = [
  "==", "!=", "<=", ">=", "+=", "-=", "*=", "/=", "//",
  "=", "<", ">", "+", "-", "*", "/", "%",
  "(", ")", "[", "]", "{", "}", ",", ":", ".",
] as const;

export type SymbolKind = (typeof SYMBOLS)[number];

/** Tokens that describe the shape of the program rather than something written in it. */
export type LayoutKind = "NEWLINE" | "INDENT" | "DEDENT" | "EOF";

/**
 * One word of a program.
 *
 * Keywords and symbols are their own kind, so a `for` token has the kind
 * "for" whether it was written `for` or `ለእያንዳንዱ`.
 */
export type Token =
  | { readonly kind: Keyword | SymbolKind | LayoutKind; readonly span: Span }
  | { readonly kind: "NAME"; readonly span: Span; readonly name: string }
  | { readonly kind: "WHOLE" | "DECIMAL"; readonly span: Span; readonly value: number }
  | { readonly kind: "TEXT"; readonly span: Span; readonly parts: readonly TextPart[] };

export type TokenKind = Token["kind"];

/** Text such as "Hello {name}" is a row of plain pieces and pieces of code. */
export type TextPart =
  | { readonly type: "plain"; readonly value: string }
  | { readonly type: "code"; readonly tokens: readonly Token[]; readonly span: Span };
