# lexer: phase 1

**Takes** source text. **Produces** a list of tokens, and a list of mistakes.

Groups characters into words and numbers, turns both spellings of a keyword into the same token, splits text at its `{ }` pieces, and uses a stack to turn indentation into `INDENT` and `DEDENT` tokens.

| File | Contains |
| --- | --- |
| [`token.ts`](token.ts) | what a token is |
| [`lexer.ts`](lexer.ts) | the lexer |

## How it is arranged

`run` goes through the program line by line. For each line, `#readIndentation` compares its start with the open blocks, and `#readStatementLine` reads tokens until the line ends. `#readToken` looks at the next character to decide what kind of token begins there.

Three things need more memory than a finite automaton has, and each has its own answer:

| What | Memory |
| --- | --- |
| Which blocks are open | a stack of indentation widths |
| Which brackets are open | a stack of brackets |
| Code inside text inside code | functions that call each other: `#readText`, `#readCode`, `#readToken` |

**Theory:** regular languages and finite automata, plus stacks.

See [How it works](../../docs/HOW_IT_WORKS.md#1-lexical-analysis-characters-to-tokens).
