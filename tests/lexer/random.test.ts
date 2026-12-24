import assert from "node:assert/strict";
import { test } from "node:test";

import { lex } from "../../src/lexer/lexer.ts";
import { createRandom } from "../support/random.ts";

const PIECES = [
  "if", "ለእያንዳንዱ", "name", "ስም", "1", "2.5", ".", '"', "'", "{", "}", "(", ")", "[", "]", "\\", "\n", "\n    ",
  "\n\t", "\r\n", " ", "#", "=", "፣", "&&", "“", "”", "፳", "\u200B", "😀", "\uD800",
];

test("any input at all gives well-formed tokens", () => {
  const random = createRandom(1);
  for (let round = 0; round < 20_000; round++) {
    const text = Array.from({ length: random(25) }, () => PIECES[random(PIECES.length)]).join("");
    const { tokens, diagnostics } = lex(text);
    const label = JSON.stringify(text);

    assert.equal(tokens.at(-1)?.kind, "EOF", label);
    let depth = 0;
    let position = 0;
    for (const { kind, span } of tokens) {
      if (kind === "INDENT") depth += 1;
      if (kind === "DEDENT") depth -= 1;
      assert.ok(depth >= 0, label);
      assert.ok(span.start >= position && span.end >= span.start && span.end <= text.length, label);
      position = span.end;
    }
    assert.equal(depth, 0, label);
    for (const { span } of diagnostics) assert.ok(span.start < span.end && span.end <= text.length, label);
  }
});

test("deeply nested mistakes do not slow the lexer down", () => {
  // The time of the processor, because other programs can be busy as well.
  const start = process.cpuUsage();
  lex('"{'.repeat(1_000));
  const { user } = process.cpuUsage(start);
  assert.ok(user < 2_000_000, `It took ${user / 1000} ms`);
});
