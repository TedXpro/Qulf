import type { SourceFile } from "../diagnostics/source.ts";
import type { Token } from "../lexer/token.ts";

const LAYOUT = new Set(["NEWLINE", "INDENT", "DEDENT", "EOF"]);

/** Shows tokens as a table: the line, the kind, and how it was written. */
export function formatTokens(tokens: readonly Token[], source: SourceFile): string {
  const rows = ["line  token       written as"];
  addRows(rows, tokens, source, "");
  return rows.join("\n");
}

function addRows(rows: string[], tokens: readonly Token[], source: SourceFile, inset: string): void {
  for (const token of tokens) {
    const line = String(source.lineAt(token.span.start)).padStart(4);
    const written = LAYOUT.has(token.kind) ? "" : source.text.slice(token.span.start, token.span.end);
    rows.push(`${line}  ${inset}${token.kind.padEnd(12)}${written}`.trimEnd());

    // Text with code inside it holds tokens of its own.
    if (token.kind !== "TEXT" || token.parts.every(({ type }) => type === "plain")) continue;
    for (const part of token.parts) {
      if (part.type === "plain") rows.push(`      ${inset}  | ${JSON.stringify(part.value)}`);
      else addRows(rows, part.tokens, source, `${inset}  | `);
    }
  }
}
