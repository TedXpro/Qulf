import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";

import type { Host } from "../simulator/execute.ts";

/** How many bytes to collect before writing them, because writing each letter alone is slow. */
const ENOUGH = 1 << 16;

/** Connects a program to the real terminal: its keyboard, its screen and its clock. */
export class Terminal implements Host {
  readonly #waiting: { stream: NodeJS.WriteStream; bytes: Uint8Array }[] = [];
  #size = 0;
  #input: AsyncIterator<Uint8Array> | undefined;

  write(stream: "output" | "mistakes", bytes: Uint8Array): void {
    this.#waiting.push({ stream: stream === "output" ? process.stdout : process.stderr, bytes });
    this.#size += bytes.length;
    if (this.#size >= ENOUGH) this.flush();
  }

  /** Really writes what was collected, in the same order. */
  flush(): void {
    while (this.#waiting.length > 0) {
      const { stream } = this.#waiting[0]!;
      const isOther = this.#waiting.findIndex((part) => part.stream !== stream);
      const parts = this.#waiting.splice(0, isOther === -1 ? this.#waiting.length : isOther);
      stream.write(Buffer.concat(parts.map(({ bytes }) => bytes)));
    }
    this.#size = 0;
  }

  async read(): Promise<Uint8Array | undefined> {
    this.flush();
    this.#input ??= process.stdin[Symbol.asyncIterator]() as AsyncIterator<Uint8Array>;
    const { value, done } = await this.#input.next();
    return done ? undefined : value;
  }

  now(): number {
    return Date.now();
  }

  async wait(milliseconds: number): Promise<void> {
    this.flush();
    // A program that prints faster than the screen can show has to wait for it.
    if (process.stdout.writableNeedDrain) await once(process.stdout, "drain");
    await sleep(milliseconds);
  }

  /** Lets the process end, even if somebody could still type something. */
  close(): void {
    this.flush();
    if (this.#input) process.stdin.destroy();
  }
}
