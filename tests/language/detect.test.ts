import assert from "node:assert/strict";
import { test } from "node:test";

import { detectLanguage } from "../../src/language/detect.ts";

test("the language is the one most words are written in", () => {
  assert.equal(detectLanguage([]), "en");
  assert.equal(detectLanguage(["for", "i", "in", "ቁጥሮች"]), "en");
  assert.equal(detectLanguage(["ለእያንዳንዱ", "i", "ውስጥ", "ቁጥሮች"]), "am");
});
