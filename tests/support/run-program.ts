import { Runtime } from "../../src/codegen/link.ts";
import { compile, understand, type CompileOptions } from "../../src/compiler.ts";
import { render } from "../../src/diagnostics/diagnostic.ts";
import { loadRuntime } from "../../src/runtime/load.ts";
import { assemble } from "../../src/simulator/assemble.ts";
import { execute, type Limits } from "../../src/simulator/execute.ts";

export const runtime = new Runtime(loadRuntime());

export interface Run {
  readonly output: string;
  readonly mistakes: string;
  readonly exitCode: number;
  readonly steps: number;
  /** How long it waited, on a clock that only moves when the program waits. */
  readonly milliseconds: number;
}

export interface RunOptions extends CompileOptions, Limits {
  readonly input?: string;
  readonly name?: string;
}

/** Compiles a program and runs it in the simulator, without really waiting. */
export async function runProgram(text: string, { input = "", name = "test.qulf", ...options }: RunOptions = {}): Promise<Run> {
  const understood = understand(name, text);
  if (!understood.checked) {
    const { diagnostics, source, language } = understood;
    throw new Error(`Rejected:\n${diagnostics.map((mistake) => render(mistake, source, language)).join("\n\n")}\n\n${text}`);
  }
  const { assembly } = compile(understood, runtime, options);
  const written = { output: [] as Uint8Array[], mistakes: [] as Uint8Array[] };
  const lines = input === "" ? [] : [new TextEncoder().encode(input)];
  let milliseconds = 0;
  const { exitCode, steps } = await execute(
    assemble(assembly),
    {
      write: (stream, bytes) => void written[stream].push(bytes),
      read: () => Promise.resolve(lines.shift()),
      now: () => milliseconds,
      wait: (duration) => {
        milliseconds += duration;
        return Promise.resolve();
      },
    },
    { steps: 100_000_000, ...options },
  );
  const decode = (parts: Uint8Array[]) => Buffer.concat(parts).toString("utf8");
  return { output: decode(written.output), mistakes: decode(written.mistakes), exitCode, steps, milliseconds };
}
