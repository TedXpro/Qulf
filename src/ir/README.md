# ir: phase 4

**Takes** a checked syntax tree. **Produces** a list of simple steps, the intermediate representation.

Flattens the tree so that every step does one thing, then removes or simplifies steps where possible.

| File | Contains |
| --- | --- |
| [`ir.ts`](ir.ts) | what a step is |
| [`build.ts`](build.ts) | from the tree to steps |
| [`optimize.ts`](optimize.ts) | fewer and simpler steps |
| [`liveness.ts`](liveness.ts) | which values are still needed at each step |
| [`format-ir.ts`](format-ir.ts) | writing the steps down, for `qulf ir` |

## How it is arranged

Steps are grouped in **blocks**. A block is always run from its first step to its last, and ends by going to another block, choosing between two, or returning.

Every value has a **shape**, which says how it is held. If the compiler knows that something is a `Whole`, a `Decimal` or a `Bool`, it is a plain number, which is fast. Everything else is an `object`: the address of a block of memory that begins with its kind.

`optimize` runs a few improvements after each other until none of them finds anything to do.

**Theory:** three-address code, basic blocks, constant folding, value numbering, liveness.

See [How it works](../../docs/HOW_IT_WORKS.md#4-ir-and-optimization-a-list-of-simple-steps).
