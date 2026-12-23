import type { Language } from "../language/vocabulary.ts";
import { MESSAGES, type Message, type MessageId } from "./messages.ts";
import type { SourceFile, Span } from "./source.ts";

/** One mistake in a program: where it is, and what to say about it. */
export interface Diagnostic {
  readonly id: MessageId;
  readonly span: Span;
  readonly message: Message;
}

/** Creates a diagnostic. The extra arguments are the ones its message needs. */
export function diagnose<Id extends MessageId>(
  id: Id,
  span: Span,
  ...details: Parameters<(typeof MESSAGES)[Id]>
): Diagnostic {
  const write = MESSAGES[id] as (...details: string[]) => Message;
  return { id, span, message: write(...details) };
}

const MARGIN = "    ";
const TAB = "    ";

/**
 * Shows a mistake the way people see it: the place, the line with the exact
 * spot marked, the problem, and what to do.
 */
export function render(diagnostic: Diagnostic, source: SourceFile, language: Language): string {
  const { span, message } = diagnostic;
  const lineNumber = source.lineAt(span.start);
  const line = source.line(lineNumber);
  const start = span.start - line.start;
  const end = Math.min(span.end - line.start, line.text.length);

  const place =
    language === "am" ? `${source.name}፣ መስመር ${lineNumber}` : `${source.name}, line ${lineNumber}`;
  const before = " ".repeat(width(line.text.slice(0, start)));
  const marks = "^".repeat(Math.max(1, width(line.text.slice(start, end))));
  const { problem, help } = message[language];

  return [
    place,
    "",
    MARGIN + line.text.replaceAll("\t", TAB),
    MARGIN + before + marks,
    "",
    problem,
    help,
  ].join("\n");
}

/** How many columns a piece of a line takes up on the screen. */
function width(text: string): number {
  let columns = 0;
  for (const character of text) {
    if (character === "\t") columns += TAB.length;
    else if (!/\p{M}/u.test(character)) columns += 1; // marks sit on the letter before them
  }
  return columns;
}
