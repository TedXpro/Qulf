# semantics: phase 3

**Takes** a syntax tree. **Produces** the same tree with every name and value worked out, or a list of mistakes.

Finds what each name refers to, works out which kinds of value it can hold on every line, and reports operations that cannot work. It also checks that the lines of a `together` block do not disturb each other.

**Theory:** symbol tables, type inference, data-flow analysis.
**Built in:** step 3, and step 7 for `together`. See [How it works](../../docs/HOW_IT_WORKS.md#3-semantic-analysis-does-it-make-sense).
