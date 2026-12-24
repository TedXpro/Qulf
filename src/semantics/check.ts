import type { Diagnostic } from "../diagnostics/diagnostic.ts";
import { WARNINGS } from "../diagnostics/messages.ts";
import type { SourceFile } from "../diagnostics/source.ts";
import type { Program } from "../parser/ast.ts";
import { analyse, type AnalysisResult } from "./analyser.ts";
import { buildScope, type Scope } from "./scope.ts";

export interface CheckResult {
  readonly diagnostics: readonly Diagnostic[];
  /** Everything the next phase needs. Undefined if the program has mistakes. */
  readonly checked: CheckedProgram | undefined;
}

export interface CheckedProgram extends AnalysisResult {
  readonly program: Program;
  readonly scope: Scope;
}

/**
 * Phase 3: finds out what every name and value means, and reports what does
 * not make sense.
 */
export function check(program: Program, source: SourceFile): CheckResult {
  const { scope, diagnostics } = buildScope(program);
  const isMistake = ({ id }: Diagnostic) => !WARNINGS.has(id);
  // With unknown names, working out what values are would only confuse.
  if (diagnostics.some(isMistake)) return { diagnostics: inOrder(diagnostics.filter(isMistake)), checked: undefined };

  const analysis = analyse(program, scope, source);
  const all = [...diagnostics, ...analysis.diagnostics];
  if (all.some(isMistake)) return { diagnostics: inOrder(all.filter(isMistake)), checked: undefined };
  return { diagnostics: inOrder(all), checked: { ...analysis, program, scope } };
}

const inOrder = (diagnostics: readonly Diagnostic[]): Diagnostic[] =>
  diagnostics.toSorted((a, b) => a.span.start - b.span.start);
