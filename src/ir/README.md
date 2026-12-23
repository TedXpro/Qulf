# ir: phase 4

**Takes** a checked syntax tree. **Produces** a list of simple steps, the intermediate representation.

Flattens the tree so that every step does one thing, then removes or simplifies steps where possible.

**Theory:** three-address code, basic blocks, optimization.
**Built in:** step 4. See [How it works](../../docs/HOW_IT_WORKS.md#4-ir-and-optimization-a-list-of-simple-steps).
