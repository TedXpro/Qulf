import assert from "node:assert/strict";
import { test } from "node:test";

import { lex } from "../../src/lexer/lexer.ts";
import { formatTree } from "../../src/parser/format-tree.ts";
import { parse } from "../../src/parser/parser.ts";

/** The tree of a correct program, as `qulf tree` shows it. */
function treeOf(text: string): string {
  const { program, diagnostics } = parse(lex(text).tokens, text);
  assert.deepEqual(diagnostics, []);
  return formatTree(program);
}

/** Two ways to write the same must give the same tree. */
const SAME: Record<string, [string, string]> = {
  "* before +": ["1 + 2 * 3", "1 + (2 * 3)"],
  "- from left to right": ["1 - 2 - 3", "(1 - 2) - 3"],
  "/ and * from left to right": ["8 / 2 * 3 // 4 % 5", "(((8 / 2) * 3) // 4) % 5"],
  "- before a value first": ["-a * b", "(-a) * b"],
  "- before what follows a value": ["-a[0].b(c)", "-(((a[0]).b)(c))"],
  "comparing after calculating": ["a + 1 < b * 2", "(a + 1) < (b * 2)"],
  "not after comparing": ["not a == b", "not (a == b)"],
  "and before or": ["a or b and c", "a or (b and c)"],
  "not before and": ["not a and b", "(not a) and b"],
  "or from left to right": ["a or b or c", "(a or b) or c"],
  "is not, not in": ["a is not b and c not in d", "(a is not b) and (c not in d)"],
  "the last comma": ["[1, 2,]", "[1, 2]"],
  "lines inside brackets": ["[\n1,\n    2\n]", "[1, 2]"],
};
for (const [name, [short, clear]] of Object.entries(SAME)) {
  test(`reads ${name}`, () => assert.equal(treeOf(`x = ${short}`), treeOf(`x = ${clear}`)));
}

test("both languages give the same tree", () => {
  assert.equal(
    treeOf("ለእያንዳንዱ x ውስጥ 1 እስከ 3:\n    ከሆነ x > 1:\n        አቋርጥ\n"),
    treeOf("for x in 1 to 3:\n    if x > 1:\n        break\n"),
  );
});

test("shows a whole program as a tree", () => {
  const program = `class A(B):
    x = 1
    fn f(a, b):
        return a.x
if a:
    pass
elif b:
    x[0] += 1
else:
    print("{a} b")
`;
  assert.equal(
    treeOf(program),
    `program
├── class A (B)
│   ├── field x
│   │   └── whole 1
│   └── fn f(a, b)
│       └── return
│           └── member x
│               └── name a
└── if
    ├── name a
    ├── then
    │   └── pass
    └── else
        └── if
            ├── name b
            ├── then
            │   └── assign +=
            │       ├── item
            │       │   ├── name x
            │       │   └── whole 0
            │       └── whole 1
            └── else
                └── call
                    ├── name print
                    └── text
                        ├── name a
                        └── " b"`,
  );
});
