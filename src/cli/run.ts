import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";

import { Runtime } from "../codegen/link.ts";
import { compile, understand, type Compiled, type Understood } from "../compiler.ts";
import { render } from "../diagnostics/diagnostic.ts";
import { formatIr } from "../ir/format-ir.ts";
import { formatTree } from "../parser/format-tree.ts";
import { loadRuntime } from "../runtime/load.ts";
import { assemble } from "../simulator/assemble.ts";
import { execute, type Host } from "../simulator/execute.ts";
import { formatTokens } from "./format-tokens.ts";

const USAGE = `Usage: qulf <command> <file.qulf>

  run       run a program
  check     look for mistakes without running it

To see what the compiler does:

  tokens    the words and signs of the program      (phase 1)
  tree      how they belong together                (phase 2)
  ir        the program as simple steps             (phase 4)
  asm       the MIPS assembly                       (phase 5)
            add a file name to save it: qulf asm hello.qulf hello.asm`;

const FINE = { en: "No mistakes found.", am: "ምንም ስህተት አልተገኘም።" } as const;

/** What the operating system is told: everything went well, the program has mistakes, or the command was wrong. */
const EXIT = { fine: 0, mistakes: 1, usage: 2 } as const;

type Command = (understood: Understood, screen: Screen, output: string | undefined) => number | Promise<number>;

/** Something to write lines on. */
class Screen {
  readonly host: Host;

  constructor(host: Host) {
    this.host = host;
  }

  show(text: string): void {
    this.host.write("output", new TextEncoder().encode(`${text}\n`));
  }

  explain(text: string): void {
    this.host.write("mistakes", new TextEncoder().encode(`${text}\n`));
  }

  explainAll({ diagnostics, source, language }: Understood): void {
    if (diagnostics.length === 0) return;
    this.explain(`${diagnostics.map((diagnostic) => render(diagnostic, source, language)).join("\n\n\n")}\n`);
  }
}

const compiled = (understood: Understood): Compiled => compile(understood, new Runtime(loadRuntime()));

/** Every command, and the part of the program it needs to be without mistakes. */
const COMMANDS: Record<string, { readonly needs: "tokens" | "program" | "checked"; readonly run: Command }> = {
  tokens: {
    needs: "tokens",
    run({ tokens, source }, screen) {
      screen.show(formatTokens(tokens!, source));
      return EXIT.fine;
    },
  },
  tree: {
    needs: "program",
    run({ program }, screen) {
      screen.show(formatTree(program!));
      return EXIT.fine;
    },
  },
  check: {
    needs: "checked",
    run({ language }, screen) {
      screen.show(FINE[language]);
      return EXIT.fine;
    },
  },
  ir: {
    needs: "checked",
    run(understood, screen) {
      screen.show(formatIr(compiled(understood).ir, understood.source));
      return EXIT.fine;
    },
  },
  asm: {
    needs: "checked",
    run(understood, screen, output) {
      const { assembly } = compiled(understood);
      if (output === undefined) screen.show(assembly.trimEnd());
      else writeFileSync(output, assembly);
      return EXIT.fine;
    },
  },
  run: {
    needs: "checked",
    async run(understood, screen) {
      const { exitCode } = await execute(assemble(compiled(understood).assembly), screen.host);
      return exitCode;
    },
  },
};

/** Runs one `qulf` command, and returns its exit code. */
export async function run(args: readonly string[], host: Host): Promise<number> {
  const screen = new Screen(host);
  const [name = "", path, output] = args;
  const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
  if (!command || path === undefined || args.length > (name === "asm" ? 3 : 2)) {
    screen.explain(USAGE);
    return EXIT.usage;
  }

  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    const reason = (error as NodeJS.ErrnoException).code === "ENOENT" ? "There is no such file" : "Cannot read this file";
    screen.explain(`${reason}: ${path}`);
    return EXIT.usage;
  }

  const understood = understand(basename(path), text);
  const isReady = understood[command.needs] !== undefined;
  // Mistakes that a later phase found do not matter to a command that shows an earlier one.
  if (!isReady || command.needs === "checked") screen.explainAll(understood);
  return isReady ? command.run(understood, screen, output) : EXIT.mistakes;
}
