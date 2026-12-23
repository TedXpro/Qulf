import assert from "node:assert/strict";
import { test } from "node:test";

import { lex } from "../../src/lexer/lexer.ts";
import type { Token } from "../../src/lexer/token.ts";

/** The tokens of a correct program. */
function tokensOf(text: string): readonly Token[] {
  const { tokens, diagnostics } = lex(text);
  assert.deepEqual(diagnostics.map(({ id }) => id), [], text);
  return tokens;
}

/** The kinds of the tokens of a correct program, separated by spaces. */
const kindsOf = (text: string) => tokensOf(text).map(({ kind }) => kind).join(" ");

test("an empty program has only an end", () => {
  assert.equal(kindsOf(""), "EOF");
  assert.equal(kindsOf("\n\n   \n# only a comment"), "EOF");
});

test("a statement ends with a NEWLINE, even on the last line", () => {
  assert.equal(kindsOf("total = 0"), "NAME = WHOLE NEWLINE EOF");
  assert.equal(kindsOf("total = 0\n"), "NAME = WHOLE NEWLINE EOF");
});

test("English and Amharic keywords give the same tokens", () => {
  const expected = "for NAME in WHOLE to WHOLE : NEWLINE INDENT pass NEWLINE DEDENT EOF";
  assert.equal(kindsOf("for i in 1 to 3:\n    pass"), expected);
  assert.equal(kindsOf("ለእያንዳንዱ ሀ ውስጥ 1 እስከ 3:\n    እለፍ"), expected);
});

test("names can use any script, digits and underscores", () => {
  const names = tokensOf("total_2 ቆጣሪ_2 _x naïve").flatMap((token) => (token.kind === "NAME" ? [token.name] : []));
  assert.deepEqual(names, ["total_2", "ቆጣሪ_2", "_x", "naïve"]);
});

test("a word that only starts like a keyword is a name", () => {
  assert.equal(kindsOf("format island tother"), "NAME NAME NAME NEWLINE EOF");
});

test("whole and decimal numbers", () => {
  const values = tokensOf("7 3.14 007 2147483648").flatMap((token) => ("value" in token ? [[token.kind, token.value]] : []));
  assert.deepEqual(values, [["WHOLE", 7], ["DECIMAL", 3.14], ["WHOLE", 7], ["WHOLE", 2147483648]]);
});

test("the longest symbol wins", () => {
  assert.equal(kindsOf("a<=b//c/=d==e"), "NAME <= NAME // NAME /= NAME == NAME NEWLINE EOF");
});

test("a dot after a name or a number starts a method", () => {
  assert.equal(kindsOf("x.text() 5.text()"), "NAME . NAME ( ) WHOLE . NAME ( ) NEWLINE EOF");
});

test("Windows line endings and a byte order mark change nothing", () => {
  const program = "if x:\n    y = 1\n\nz = 2\n";
  assert.equal(kindsOf("\uFEFF" + program.replaceAll("\n", "\r\n")), kindsOf(program));
});

// ----------------------------------------------------------- indentation

test("indentation opens and closes blocks", () => {
  assert.equal(
    kindsOf("if a:\n    if b:\n        c\nd"),
    "if NAME : NEWLINE INDENT if NAME : NEWLINE INDENT NAME NEWLINE DEDENT DEDENT NAME NEWLINE EOF",
  );
});

test("open blocks are closed at the end of the program", () => {
  assert.equal(kindsOf("if a:\n  if b:\n    c"), "if NAME : NEWLINE INDENT if NAME : NEWLINE INDENT NAME NEWLINE DEDENT DEDENT EOF");
});

test("blank lines and comments do not affect blocks", () => {
  assert.equal(kindsOf("if a:\n    b\n\n# comment\n    c"), "if NAME : NEWLINE INDENT NAME NEWLINE NAME NEWLINE DEDENT EOF");
});

test("tabs can be used for indentation", () => {
  assert.equal(kindsOf("if a:\n\tb\nc"), "if NAME : NEWLINE INDENT NAME NEWLINE DEDENT NAME NEWLINE EOF");
});

test("line ends and indentation mean nothing inside brackets", () => {
  assert.equal(kindsOf("x = [\n    1, # one\n  2\n]\ny"), "NAME = [ WHOLE , WHOLE ] NEWLINE NAME NEWLINE EOF");
});

// ------------------------------------------------------------------ text

/** The parts of a text, with code shown as the kinds of its tokens. */
function partsOf(text: string): unknown[] {
  const [token] = tokensOf(text);
  assert.ok(token?.kind === "TEXT");
  return token.parts.map((part) => (part.type === "plain" ? part.value : part.tokens.map(({ kind }) => kind)));
}

test("text is split at its pieces of code", () => {
  assert.deepEqual(partsOf('"Hello {name}!"'), ["Hello ", ["NAME"], "!"]);
  assert.deepEqual(partsOf('"{a}{b + 1}"'), [["NAME"], ["NAME", "+", "WHOLE"]]);
  assert.deepEqual(partsOf('""'), []);
});

test("code inside text can contain text and dictionaries", () => {
  assert.deepEqual(partsOf('"{prices["coffee"]}"'), [["NAME", "[", "TEXT", "]"]]);
  assert.deepEqual(partsOf('"{ {1: "a"}[1] }"'), [["{", "WHOLE", ":", "TEXT", "}", "[", "WHOLE", "]"]]);
});

test("double braces and backslashes give real characters", () => {
  assert.deepEqual(partsOf('"{{x}}"'), ["{x}"]);
  assert.deepEqual(partsOf(String.raw`"a\n\t\"\\"`), ['a\n\t"\\']);
});

test("a # inside text is not a comment", () => {
  assert.deepEqual(partsOf('"# 1"'), ["# 1"]);
});

// -------------------------------------------------------------- mistakes

/** Each mistake in a program, with the exact text it points at. */
const mistakesIn = (text: string) => lex(text).diagnostics.map(({ id, span }) => [id, text.slice(span.start, span.end)]);

const mistakes: ReadonlyArray<[program: string, ...expected: [id: string, marked: string][]]> = [
  ["a = @", ["unknownCharacter", "@"]],
  ["a && b || c", ["useInstead", "&&"], ["useInstead", "||"]],
  ["f(a፣ b)", ["useInstead", "፣"]],
  ["a = 1;", ["oneStatementPerLine", ";"]],
  ["a = ፳፩", ["ethiopicNumber", "፳፩"]],
  ["a = 2147483649", ["wholeTooLarge", "2147483649"]],
  ["a = 1.2.3", ["tooManyPoints", "1.2.3"]],
  ["a = .5", ["missingZero", ".5"]],
  ["repeat 3times:", ["missingSpace", "3times"]],
  ["2nd = 1", ["nameStartsWithDigit", "2nd"]],
  ["a = 'hi'", ["wrongQuotes", "'hi'"]],
  ["a = “hi”", ["wrongQuotes", "“hi”"]],
  ['print("hi)', ["unclosedText", '"hi)']],
  ['print("hi)\r\nb = 1', ["unclosedText", '"hi)']],
  [String.raw`a = "\q"`, ["unknownEscape", String.raw`\q`]],
  ['print("{")', ["unclosedBrace", "{"]],
  ['print("{name")', ["unclosedBrace", "{"]],
  ['a = "}"', ["strayBrace", "}"]],
  ['a = "{}"', ["emptyBraces", "{}"]],
  ['a = "{f(b}"', ["unclosedBracket", "("]],
  ["if a:\n        b\n    c\nd", ["unalignedLine", "    "]],
  ["if a:\n    b\n\tc\n\td", ["mixedIndentation", "\t"]],
  ["f(1\ng(2", ["unclosedBracket", "("], ["unclosedBracket", "("]],
  ["f([1)", ["unclosedBracket", "["]],
];

for (const [program, ...expected] of mistakes) {
  test(`finds ${expected.map(([id]) => id).join(" and ")} in ${JSON.stringify(program)}`, () => {
    assert.deepEqual(mistakesIn(program), expected);
  });
}

test("a forgotten bracket does not swallow the next statement", () => {
  const { tokens, diagnostics } = lex('greet("Sara"\nfor i in x:\n    pass');
  assert.deepEqual(diagnostics.map(({ id }) => id), ["unclosedBracket"]);
  assert.equal(
    tokens.map(({ kind }) => kind).join(" "),
    "NAME ( TEXT NEWLINE for NAME in NAME : NEWLINE INDENT pass NEWLINE DEDENT EOF",
  );
});

test("several mistakes are reported in order", () => {
  assert.deepEqual(mistakesIn("a = 'x'\nb = 1;\nc = @").map(([id]) => id), ["wrongQuotes", "oneStatementPerLine", "unknownCharacter"]);
});
