# cli

The `qulf` command. It can stop after a phase and show the result, which makes the compiler easy to study.

| Command | Does |
| --- | --- |
| `qulf run file.qulf` | runs a program |
| `qulf check file.qulf` | looks for mistakes without running it |
| `qulf tokens file.qulf` | shows the tokens (phase 1) |
| `qulf tree file.qulf` | shows the syntax tree (phase 2) |
| `qulf ir file.qulf` | shows the simple steps (phase 4) |
| `qulf asm file.qulf [file.asm]` | shows the assembly, or saves it (phase 5) |

During development, run it as `npm run -s qulf run file.qulf`.

The exit code is 0 if everything went well, 1 if the program has a mistake or stopped because of one, and 2 if the command was used in a wrong way.

| File | Contains |
| --- | --- |
| [`main.ts`](main.ts) | the start |
| [`run.ts`](run.ts) | the commands |
| [`terminal.ts`](terminal.ts) | connects a running program to the keyboard, the screen and the clock |
| [`format-tokens.ts`](format-tokens.ts) | the table of tokens |
