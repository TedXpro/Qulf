# codegen: phase 5

**Takes** the list of simple steps. **Produces** MIPS32 assembly that runs in MARS and in the simulator.

Chooses instructions for every step, decides which values live in registers and which on the stack, and adds the parts of the runtime that the program needs.

| File | Contains |
| --- | --- |
| [`generate.ts`](generate.ts) | from steps to instructions |
| [`registers.ts`](registers.ts) | giving out registers, by colouring a graph |
| [`data.ts`](data.ts) | text and other constants |
| [`link.ts`](link.ts) | finding the parts of the runtime that are needed |

## How functions call each other

| What | Where |
| --- | --- |
| The first values given to a function | `$a0` to `$a3`, and `$f12` and `$f14` for decimals |
| Further values | on the stack, 8 bytes each |
| What a function gives back | `$v0`, or `$f0` for a decimal |
| Values that are not needed after a call | `$t0` to `$t7`, `$f4` to `$f10`, `$f16`, `$f18` |
| Values that are needed after a call | `$s0` to `$s7`, `$f20` to `$f30`. A function that uses one saves it first |
| Work inside a single step | `$t8`, `$t9`, `$v0`, `$v1`, `$f0`, `$f2` |
| How deep the stack may go | `$gp` |

**Theory:** instruction selection, register allocation, calling conventions.

See [How it works](../../docs/HOW_IT_WORKS.md#5-code-generation-mips32-assembly).
