# simulator

Runs the MIPS32 assembly that the compiler produces. It supports only the instructions and system calls that Qulf uses. Its results are compared with MARS to make sure they agree.

| File | Contains |
| --- | --- |
| [`instructions.ts`](instructions.ts) | the instructions, and what follows each of them |
| [`assemble.ts`](assemble.ts) | from assembly text to instructions and memory |
| [`machine.ts`](machine.ts) | the computer: registers, memory, and what each instruction does |
| [`execute.ts`](execute.ts) | running a program from start to end |

## How it is arranged

The assembler reads the text twice. The first time, it finds the address of every label. The second time, it can use them, also those that come later.

`Machine.run` does a limited number of instructions and then says why it stopped: it is still running, waiting, in need of input, or finished. Because it never blocks, a web page stays usable while a program runs. `execute` connects it to a `Host`, which can be a terminal, a web page, or a test with a clock of its own.

When an instruction fails, such as an `add` whose result is too large, the machine jumps to the handler of the program, as a real processor does.

**Theory:** two-pass assembly; the fetch, decode, execute cycle; exceptions.
