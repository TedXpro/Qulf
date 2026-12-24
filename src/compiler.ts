import { generate } from "./codegen/generate.ts";
import type { Runtime } from "./codegen/link.ts";
import type { Diagnostic } from "./diagnostics/diagnostic.ts";
import { SourceFile } from "./diagnostics/source.ts";
import { buildIr } from "./ir/build.ts";
import type { IrProgram } from "./ir/ir.ts";
import { optimize, removeUnreachable } from "./ir/optimize.ts";
import { detectLanguage } from "./language/detect.ts";
import type { Language } from "./language/vocabulary.ts";
import { lex } from "./lexer/lexer.ts";
import type { Token } from "./lexer/token.ts";
import type { Program } from "./parser/ast.ts";
import { parse } from "./parser/parser.ts";
import { check, type CheckedProgram } from "./semantics/check.ts";

/** What the first three phases found out about a program. */
export interface Understood {
  readonly source: SourceFile;
  /** The language most of the program is written in, used for messages. */
  readonly language: Language;
  // What each phase made of the program. Undefined if it, or a phase before it, found mistakes.
  readonly tokens: readonly Token[] | undefined;
  readonly program: Program | undefined;
  readonly checked: CheckedProgram | undefined;
  /** Mistakes, or only hints if `checked` is there. */
  readonly diagnostics: readonly Diagnostic[];
}

/**
 * Runs the phases that understand a program: lexer, parser and meaning.
 * Each phase only runs if the one before it found no mistakes.
 */
export function understand(name: string, text: string): Understood {
  const source = new SourceFile(name, text);
  const { tokens, diagnostics } = lex(text);
  const words = tokens.map(({ span }) => text.slice(span.start, span.end)).filter((word) => /^[\p{L}_]/u.test(word));
  const nothing = { tokens: undefined, program: undefined, checked: undefined };
  const base = { source, language: detectLanguage(words), ...nothing };
  if (diagnostics.length > 0) return { ...base, diagnostics };

  const parsed = parse(tokens, text);
  if (parsed.diagnostics.length > 0) return { ...base, tokens, diagnostics: parsed.diagnostics };
  return { ...base, tokens, program: parsed.program, ...check(parsed.program, source) };
}

/** A program in every form it has after its meaning is known. */
export interface Compiled {
  readonly ir: IrProgram;
  readonly assembly: string;
}

export interface CompileOptions {
  /** Leaves out the optimizer, to compare. */
  readonly optimize?: boolean;
}

/** Runs the phases that produce something: steps and assembly. */
export function compile(understood: Understood, runtime: Runtime, { optimize: isOptimized = true }: CompileOptions = {}): Compiled {
  const { checked, source, language } = understood;
  if (!checked) throw new Error("A program with mistakes cannot be compiled");
  const steps = removeUnreachable(buildIr(checked, source));
  const ir = isOptimized ? optimize(steps) : steps;
  return { ir, assembly: generate(ir, source, language, runtime) };
}
