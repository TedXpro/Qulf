import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  BUILTINS,
  KEYWORDS,
  METHODS,
  findBuiltin,
  findKeyword,
  findMethod,
  foldSpelling,
} from "../../src/language/vocabulary.ts";

const tables = [
  { name: "keyword", words: KEYWORDS, find: findKeyword },
  { name: "built-in", words: BUILTINS, find: findBuiltin },
  { name: "method", words: METHODS, find: findMethod },
];
const allWords = tables.flatMap(({ words }) => Object.entries(words));

for (const { name, words, find } of tables) {
  test(`both spellings of a ${name} are recognised as the same word`, () => {
    for (const [english, amharic] of Object.entries(words)) {
      assert.equal(find(english), english);
      assert.equal(find(amharic), english);
    }
  });
}

test("letters that sound the same are accepted in reserved words", () => {
  assert.equal(findKeyword("ሀሰት"), "false"); // table spelling: ሐሰት
  assert.equal(findBuiltin("ፅሁፍ"), "Text"); // table spelling: ጽሑፍ
  assert.equal(findMethod("እንደፅሁፍ"), "text"); // table spelling: እንደጽሑፍ
});

test("ordinary names are not reserved", () => {
  for (const name of ["total", "ጠቅላላ", "If", "number", "toString", "constructor"]) {
    for (const { find } of tables) assert.equal(find(name), undefined, name);
  }
});

test("no two words clash, even after folding", () => {
  const seen = new Map<string, string>();
  for (const [english, amharic] of allWords) {
    for (const spelling of [english, foldSpelling(amharic)]) {
      assert.equal(seen.get(spelling), undefined, `${spelling} is used by ${seen.get(spelling)} and ${english}`);
      seen.set(spelling, english);
    }
  }
});

test("every Amharic word is a valid name written in Ge'ez letters", () => {
  for (const [english, amharic] of allWords) {
    assert.match(amharic, /^[\u1200-\u135A]+(_[\u1200-\u135A]+)*$/u, english);
  }
});

test("docs/KEYWORDS.md lists exactly the words in the tables", () => {
  const page = readFileSync(new URL("../../docs/KEYWORDS.md", import.meta.url), "utf8");
  const documented = [...page.matchAll(/^\| `([A-Za-z_]+)` \| `([^`]+)` \|/gm)].map(([, english, amharic]) => [english, amharic]);
  assert.deepEqual(documented.sort(), allWords.map(([english, amharic]) => [english, amharic]).sort());
});
