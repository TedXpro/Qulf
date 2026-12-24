import type { Executable } from "./assemble.ts";
import { Machine } from "./machine.ts";

/** What connects a running program to the world: a terminal, a web page, or a test. */
export interface Host {
  write(stream: "output" | "mistakes", bytes: Uint8Array): void;
  /** The next input, or undefined if there will be no more. */
  read(): Promise<Uint8Array | undefined>;
  now(): number;
  wait(milliseconds: number): Promise<void>;
}

export interface Result {
  readonly exitCode: number;
  /** How many instructions were done. */
  readonly steps: number;
}

export interface Limits {
  readonly memory?: number;
  readonly steps?: number;
}

/** How many instructions to do before letting the terminal or web page do its own work. */
const SLICE = 5_000_000;

/** Runs a program from start to end. */
export async function execute(executable: Executable, host: Host, { memory, steps = Infinity }: Limits = {}): Promise<Result> {
  const machine = new Machine(executable, {
    write: (stream, bytes) => host.write(stream, bytes),
    now: () => host.now(),
    ...(memory !== undefined && { memoryLimit: memory }),
  });
  while (true) {
    const status = machine.run(SLICE);
    switch (status.type) {
      case "finished":
        return { exitCode: status.exitCode, steps: machine.steps };
      case "running":
        if (machine.steps >= steps) throw new Error(`The program did not end after ${machine.steps} instructions`);
        await host.wait(0);
        break;
      case "waiting":
        await host.wait(status.milliseconds);
        break;
      case "input": {
        const bytes = await host.read();
        if (bytes === undefined) machine.endInput();
        else machine.giveInput(bytes);
      }
    }
  }
}
