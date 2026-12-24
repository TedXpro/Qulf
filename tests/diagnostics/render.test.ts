import assert from "node:assert/strict";
import { test } from "node:test";

import { diagnose, render } from "../../src/diagnostics/diagnostic.ts";
import { MESSAGES, type Message, type MessageId } from "../../src/diagnostics/messages.ts";
import { SourceFile } from "../../src/diagnostics/source.ts";

test("a message shows the place, the exact spot, the problem and the help", () => {
  const source = new SourceFile("hello.qulf", 'x = 1\r\nprint("hi)\r\n');
  assert.equal(
    render(diagnose("unclosedText", { start: 13, end: 17 }), source, "en"),
    `hello.qulf, line 2

    print("hi)
          ^^^^

This text has no closing quote.
Add " where the text ends.`,
  );
});

test("a message can be shown in Amharic", () => {
  const source = new SourceFile("ሰላም.qulf", "ሀ && ለ");
  assert.equal(
    render(diagnose("useInstead", { start: 2, end: 4 }, "&&", "and"), source, "am"),
    `ሰላም.qulf፣ መስመር 1

    ሀ && ለ
      ^^

ቁልፍ && የሚለውን አይጠቀምም።
በምትኩ እና ብለው ይጻፉ።`,
  );
});

test("the marks line up after tabs and combined letters", () => {
  const marksUnder = (text: string, start: number) =>
    render(diagnose("strayBrace", { start, end: start + 1 }), new SourceFile("t", text), "en").split("\n")[3];
  assert.equal(marksUnder("\t}", 1), "        ^");
  assert.equal(marksUnder("e\u0301}", 2), "     ^");
});

test("every message is written in both languages", () => {
  for (const id of Object.keys(MESSAGES) as MessageId[]) {
    const detail = Object.assign("x", { en: "x", am: "ሀ" });
    const message = (MESSAGES[id] as (...details: unknown[]) => Message)(detail, detail, detail);
    assert.match(message.am.problem, /\p{Script=Ethiopic}/u, id);
    assert.match(message.am.help, /\p{Script=Ethiopic}/u, id);
    assert.doesNotMatch(message.en.problem + message.en.help, /\p{Script=Ethiopic}/u, id);
  }
});
