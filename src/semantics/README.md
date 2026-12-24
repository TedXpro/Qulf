# semantics: phase 3

**Takes** a syntax tree. **Produces** what every name and value in it is, and a list of mistakes and hints.

Finds what each name refers to, works out which kinds of value it can hold on every line, and reports operations that cannot work. It also checks that the lines of a `together` block do not disturb each other.

| File | Contains |
| --- | --- |
| [`check.ts`](check.ts) | the whole phase in one function |
| [`scope.ts`](scope.ts) | the symbol table: which names exist, and what they refer to |
| [`similar.ts`](similar.ts) | finding the name that somebody probably meant |
| [`kinds.ts`](kinds.ts) | what a value can be |
| [`analysis.ts`](analysis.ts) | what is known at one place in the program |
| [`analyser.ts`](analyser.ts) | the analysis |

## How it is arranged

A **type** is a set of possibilities, such as `Whole or Text`. For lists, dictionaries and objects, the possibility also says *where in the program* they were created. That is how the compiler knows that two lines of `together` use different lists.

A **state** says what each variable can hold at one point. An `if` copies it for both branches and joins them afterwards. A loop is repeated until its state no longer changes. The whole program is repeated as well, until nothing new is learned about any list, field or function. This always ends, because sets only grow. After that, the program is gone through once more to report mistakes.

An **instance** is a function together with the kinds it is called with. Each has its own result and its own list of what it reads and changes.

**Theory:** symbol tables, type inference, data-flow analysis, fixed points.

See [How it works](../../docs/HOW_IT_WORKS.md#3-semantic-analysis-does-it-make-sense).
