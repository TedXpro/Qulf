import type { Language } from "../language/vocabulary.ts";
import { MESSAGES, WARNINGS, type Localized, type Message, type MessageId } from "./messages.ts";
import type { SourceFile, Span } from "./source.ts";

/** One mistake in a program: where it is, and what to say about it. */
export interface Diagnostic {
  readonly id: MessageId;
  readonly span: Span;
  readonly message: Message;
  /** Parts of the line to mark and name instead of the whole span. */
  readonly labels?: readonly Label[];
  /** Where the mistake comes from, if that is somewhere else. */
  readonly note?: Localized;
}

export interface Label {
  readonly span: Span;
  readonly text: Localized;
}

/** Creates a diagnostic. The extra arguments are the ones its message needs. */
export function diagnose<Id extends MessageId>(
  id: Id,
  span: Span,
  ...details: Parameters<(typeof MESSAGES)[Id]>
): Diagnostic {
  const write = MESSAGES[id] as (...details: unknown[]) => Message;
  return { id, span, message: write(...details) };
}

export const MARGIN = "    ";
export const TAB = "    ";

/**
 * Shows a mistake the way people see it: the place, the line with the exact
 * spot marked, the problem, and what to do.
 */
export function render(diagnostic: Diagnostic, source: SourceFile, language: Language): string {
  const { id, span, labels, message, note } = diagnostic;
  const { problem, help } = message[language];
  const place = renderPlace({ span, labels, isHint: WARNINGS.has(id) }, source, language);
  return `${place}${problem}\n${help}${note === undefined ? "" : `\n\n${note[language]}`}`;
}

/** The first part of a message: the place, and the line with the exact spot marked. */
export function renderPlace(
  { span, labels, isHint = false }: { span: Span; labels?: readonly Label[] | undefined; isHint?: boolean },
  source: SourceFile,
  language: Language,
): string {
  const lineNumber = source.lineAt(span.start);
  const line = source.line(lineNumber);
  const hint = language === "am" ? " (ጥቆማ)" : " (hint)";
  const number = `${lineNumber}${isHint ? hint : ""}`;
  const place = language === "am" ? `${source.name}፣ መስመር ${number}` : `${source.name}, line ${number}`;

  // Labels only make sense if everything they mark is on this one line.
  const isOnLine = ({ span }: Label) => span.start >= line.start && span.end <= line.start + line.text.length;
  const marked = labels?.every(isOnLine) ? labels : [{ span, text: { en: "", am: "" } }];

  let marks = "";
  let names = "";
  for (const { span, text } of marked) {
    const start = span.start - line.start;
    const end = Math.min(span.end - line.start, line.text.length);
    const column = width(line.text.slice(0, start));
    marks = marks.padEnd(column) + "^".repeat(Math.max(1, width(line.text.slice(start, end))));
    names = names.padEnd(column) + text[language] + " ";
  }

  const lines = [place, "", MARGIN + line.text.replaceAll("\t", TAB), MARGIN + marks];
  if (names.trim() !== "") lines.push(MARGIN + names.trimEnd());
  return [...lines, "", ""].join("\n");
}

/** How many columns a piece of a line takes up on the screen. */
export function width(text: string): number {
  let columns = 0;
  for (const character of text) {
    if (character === "\t") columns += TAB.length;
    else if (!/\p{M}/u.test(character)) columns += 1; // marks sit on the letter before them
  }
  return columns;
}
