import { KIND_NUMBERS, type IrClass } from "../ir/ir.ts";

/** Text of the program for a comment. Characters that would end the line become spaces. */
export const inComment = (text: string): string => text.replace(/[\p{Cc}\u2028\u2029]/gu, " ");

/** Collects the values that a program contains, each only once. */
export class DataSection {
  readonly #lines: string[] = [];
  readonly #labels = new Map<string, string>();
  readonly #counts = new Map<string, number>();

  get lines(): readonly string[] {
    return this.#lines;
  }

  /** A text object: [kind, how many letters, how many bytes, the bytes]. */
  text(value: string, label?: string): string {
    return this.#once("text", value, label, (name) => {
      const bytes = new TextEncoder().encode(value);
      const comment = `# ${inComment(JSON.stringify(value))}`;
      this.#lines.push(".align 2", `${name}: .word ${KIND_NUMBERS.Text}, ${[...value].length}, ${bytes.length}`);
      if (bytes.length === 0) return;
      // MARS only keeps the last byte of a letter that is not ASCII, so those
      // texts are written as numbers.
      const isAscii = bytes.length === value.length && !/[^\n\t -~]/.test(value);
      if (isAscii) this.#lines.push(`    .ascii ${JSON.stringify(value)}`);
      else this.#lines.push(`    .byte ${new Int8Array(bytes).join(", ")}`, `    ${comment}`);
    });
  }

  whole(value: number): string {
    return this.#once("whole", String(value), undefined, (name) => {
      this.#lines.push(".align 2", `${name}: .word ${KIND_NUMBERS.Whole}, ${value}`);
    });
  }

  decimal(value: number): string {
    const key = Object.is(value, -0) ? "-0" : String(value);
    return this.#once("decimal", key, undefined, (name) => {
      const [low, high] = new Uint32Array(new Float64Array([value]).buffer);
      this.#lines.push(".align 3", `${name}: .word ${KIND_NUMBERS.Decimal}, 0, ${hex(low!)}, ${hex(high!)}    # ${key}`);
    });
  }

  /** The two bools. The second one is `true`, and begins 8 bytes later. */
  bools(): string {
    return this.#once("bools", "", "bools", (name) => {
      this.#lines.push(".align 2", `${name}: .word ${KIND_NUMBERS.Bool}, 0, ${KIND_NUMBERS.Bool}, 1`);
    });
  }

  /** What the runtime knows about a class. */
  class(info: IrClass, label: string, parent: string | undefined, textMethod: string | undefined): void {
    const names = [info.name, ...info.fields].map((name) => this.text(name));
    const [name, ...fields] = names;
    this.#lines.push(".align 2");
    this.#lines.push(`${label}: .word ${[name, parent ?? 0, fields.length, textMethod ?? 0, ...fields].join(", ")}`);
  }

  global(label: string, isDecimal: boolean): void {
    this.#lines.push(`.align ${isDecimal ? 3 : 2}`, `${label}: .word 0${isDecimal ? ", 0" : ""}`);
  }

  #once(kind: string, key: string, label: string | undefined, write: (label: string) => void): string {
    const id = label ?? `${kind} ${key}`;
    let name = this.#labels.get(id);
    if (name === undefined) {
      const count = (this.#counts.get(kind) ?? 0) + 1;
      if (label === undefined) this.#counts.set(kind, count);
      name = label ?? `${kind}_${count}`;
      this.#labels.set(id, name);
      write(name);
    }
    return name;
  }
}

const hex = (value: number): string => `0x${value.toString(16).padStart(8, "0")}`;
