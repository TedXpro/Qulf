# lexer: phase 1

**Takes** source text. **Produces** a list of tokens.

Groups characters into words and numbers, turns both spellings of a keyword into the same token, splits text at its `{ }` pieces, and uses a stack to turn indentation into `INDENT` and `DEDENT` tokens.

**Theory:** regular languages and finite automata, plus a stack for indentation.
**Built in:** step 1. See [How it works](../../docs/HOW_IT_WORKS.md#1-lexical-analysis-characters-to-tokens).
