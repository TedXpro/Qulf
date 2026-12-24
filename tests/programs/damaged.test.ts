import assert from "node:assert/strict";
import { test } from "node:test";

import { understand } from "../../src/compiler.ts";
import { render } from "../../src/diagnostics/diagnostic.ts";
import { damagedProgram } from "../support/damage.ts";
import { runProgram } from "../support/run-program.ts";

test("damaged programs are explained, or run, but never break the compiler", async () => {
  let accepted = 0;
  for (let seed = 0; seed < 3_000; seed++) {
    const program = damagedProgram(seed);
    const { source, language, checked, diagnostics } = understand("test.qulf", program);
    for (const diagnostic of diagnostics) assert.ok(render(diagnostic, source, language).length > 0);
    if (!checked) {
      assert.ok(diagnostics.length > 0, program);
      continue;
    }

    accepted += 1;
    const limits = { input: "2\n3\n4\n5\n", steps: 5_000_000, memory: 8 << 20 };
    const [fast, plain] = await Promise.all(
      [true, false].map((optimize) =>
        runProgram(program, { ...limits, optimize }).catch((error: Error) => {
          // Damage can cause endless loops. Everything else is a mistake of the compiler.
          if (!error.message.startsWith("The program did not end")) throw new Error(`${error.stack}\n\n${program}`);
          return undefined;
        }),
      ),
    );
    if (fast && plain) assert.deepEqual([plain.output, plain.mistakes], [fast.output, fast.mistakes], program);
  }
  assert.ok(accepted > 100);
});
