# parser: phase 2

**Takes** a list of tokens. **Produces** a syntax tree, and a list of mistakes.

Checks that the tokens follow the [grammar](../../docs/GRAMMAR.md), with one function per grammar rule.

| File | Contains |
| --- | --- |
| [`ast.ts`](ast.ts) | what the tree is made of |
| [`parser.ts`](parser.ts) | the parser |
| [`format-tree.ts`](format-tree.ts) | drawing the tree, for `qulf tree` |

## How it is arranged

`program` reads functions, classes and statements until the end. `#statement` looks at the next token to choose the rule, such as `#if` or `#for`. Each level of the grammar for expressions is a function that calls the next, tighter one, so `*` ends up below `+` in the tree without any extra work.

A mistake is thrown as a `Mistake`. `#recovering` catches it, reports it, and moves to the next statement.

**Theory:** context-free grammars, recursive descent, LL(1).

See [How it works](../../docs/HOW_IT_WORKS.md#2-syntax-analysis-tokens-to-a-tree).
