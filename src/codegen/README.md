# codegen: phase 5

**Takes** the list of simple steps. **Produces** MIPS32 assembly that runs in MARS and in the simulator.

Chooses instructions for every step, decides which values live in registers and which on the stack, and adds the runtime.

**Theory:** instruction selection, register allocation, calling conventions.
**Built in:** step 5. See [How it works](../../docs/HOW_IT_WORKS.md#5-code-generation-mips32-assembly).
