/** One routine or piece of data of the runtime. */
interface Unit {
  readonly section: "data" | "text";
  readonly code: string;
  /** Every label that it mentions but does not define. */
  readonly needs: ReadonlySet<string>;
}

/** The parts of the runtime that a program needs. */
export interface Linked {
  /** The names of the parts. */
  readonly used: ReadonlySet<string>;
  readonly data: readonly string[];
  readonly text: readonly string[];
  /** Labels that the runtime expects the compiler to provide. */
  readonly missing: ReadonlySet<string>;
}

/**
 * The runtime, split into parts, so that a program only gets those it uses.
 *
 * In the .asm files, every part begins with `.globl`, right after the comment
 * that describes it. The parts that one part needs are found by looking for the
 * names of others in its code.
 */
export class Runtime {
  readonly #units = new Map<string, Unit>();
  /** The part in which each label is defined. */
  readonly #owners = new Map<string, string>();
  readonly #canFail = new Map<string, boolean>();

  constructor(assembly: string) {
    const parts = new Map<string, string[]>();
    let comment: string[] = [];
    let current: string[] = [];
    for (const line of assembly.split(/\r?\n/)) {
      const name = /^\.globl (\S+)/.exec(line)?.[1];
      if (name !== undefined) {
        // The comment was collected as the end of the part before.
        current.splice(current.length - comment.length);
        parts.set(name, (current = [...comment]));
        comment = [];
        continue;
      }
      comment = line.startsWith("#") ? [...comment, line] : [];
      current.push(line);
    }

    for (const [name, lines] of parts) {
      const section = lines.includes(".data") ? "data" : "text";
      const code = lines.filter((line) => line !== ".data" && line !== ".text").join("\n").trimEnd();
      for (const [, label] of code.matchAll(/^(\w+):/gm)) this.#owners.set(label!, name);
      this.#units.set(name, { section, code, needs: new Set() });
    }
    for (const [name, unit] of this.#units) this.#units.set(name, { ...unit, needs: this.#namesIn(name, unit.code) });
  }

  #namesIn(name: string, code: string): Set<string> {
    const names = new Set<string>();
    for (const line of code.split("\n")) {
      const instruction = line.replace(/#.*/, "").replace(/"(?:[^"\\]|\\.)*"/g, "").replace(/^\w+:/, "");
      const [operation = "", ...operands] = instruction.trim().split(/[\s,()+]+/);
      const values = operation === ".word" ? operands : operands.slice(-3);
      for (const word of values) {
        if (/^[a-z_][a-zA-Z_]\w*$/.test(word) && this.#owners.get(word) !== name) names.add(word);
      }
    }
    return names;
  }

  /** Whether a routine can stop the program with a message about the line that called it. */
  canFail(routine: string, seen = new Set<string>()): boolean {
    const known = this.#canFail.get(routine);
    if (known !== undefined || seen.has(routine)) return known ?? false;
    seen.add(routine);
    const unit = this.#units.get(routine);
    if (!unit) return false;
    // `add` and `sub` stop the program if the result is too large.
    const result =
      routine === "fail" ||
      /^\s+(?:add|sub) /m.test(unit.code) ||
      [...unit.needs].some((name) => this.canFail(this.#owners.get(name) ?? name, seen));
    if (seen.size === 1 || result) this.#canFail.set(routine, result);
    return result;
  }

  /** Collects some routines, everything they need, everything that needs, and so on. */
  link(routines: Iterable<string>): Linked {
    const missing = new Set<string>();
    const used = new Set<string>();
    const waiting = [...routines];
    for (let name = waiting.pop(); name !== undefined; name = waiting.pop()) {
      const owner = this.#owners.get(name);
      if (owner === undefined) missing.add(name);
      else if (!used.has(owner)) {
        used.add(owner);
        waiting.push(...this.#units.get(owner)!.needs);
      }
    }
    const code = (section: "data" | "text") =>
      [...this.#units].filter(([name, unit]) => used.has(name) && unit.section === section).map(([, unit]) => unit.code);
    return { data: code("data"), text: code("text"), missing, used };
  }
}
