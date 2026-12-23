import { readFileSync } from "node:fs";
import { basename } from "node:path";

import { render } from "../diagnostics/diagnostic.ts";
import { SourceFile } from "../diagnostics/source.ts";
import { detectLanguage } from "../language/detect.ts";
import { lex } from "../lexer/lexer.ts";
import { formatTokens } from "./format-tokens.ts";

const USAGE = `Usage: qulf tokens <file.qulf>

  tokens    show the tokens of a program (phase 1)`;

/** What a command produced. `exitCode` is 0 only if everything went well. */
export interface Outcome {
  readonly exitCode: number;
  readonly output: string;
}

/** Runs one `qulf` command. */
export function run(args: readonly string[]): Outcome {
  const [command, path] = args;
  if (command !== "tokens" || path === undefined || args.length > 2) {
    return { exitCode: 2, output: USAGE };
  }

  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    const reason = (error as NodeJS.ErrnoException).code === "ENOENT" ? "There is no such file" : "Cannot read this file";
    return { exitCode: 2, output: `${reason}: ${path}` };
  }

  const source = new SourceFile(basename(path), text);
  const { tokens, diagnostics } = lex(text);
  if (diagnostics.length === 0) return { exitCode: 0, output: formatTokens(tokens, source) };

  const words = tokens.map(({ span }) => text.slice(span.start, span.end)).filter((word) => /^[\p{L}_]/u.test(word));
  const language = detectLanguage(words);
  return { exitCode: 1, output: diagnostics.map((mistake) => render(mistake, source, language)).join("\n\n\n") };
}
