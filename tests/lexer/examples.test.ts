import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

import { lex } from "../../src/lexer/lexer.ts";
import type { Token } from "../../src/lexer/token.ts";

const examples = new URL("../../examples/", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, examples), "utf8");

/** The kinds of all tokens, including those of the code inside text. */
function shapeOf(tokens: readonly Token[]): unknown[] {
  return tokens.map((token) =>
    token.kind === "TEXT"
      ? token.parts.flatMap((part) => (part.type === "code" ? [shapeOf(part.tokens)] : []))
      : token.kind,
  );
}

test("every example exists in both languages", () => {
  assert.deepEqual(readdirSync(new URL("am/", examples)), readdirSync(new URL("en/", examples)));
});

for (const name of readdirSync(new URL("en/", examples))) {
  test(`${name} has the same tokens in both languages`, () => {
    const english = lex(read(`en/${name}`));
    const amharic = lex(read(`am/${name}`));
    assert.deepEqual(english.diagnostics, []);
    assert.deepEqual(amharic.diagnostics, []);
    assert.deepEqual(shapeOf(amharic.tokens), shapeOf(english.tokens));
  });
}
