import assert from "node:assert/strict";
import { test } from "node:test";

import { understand } from "../../src/compiler.ts";
import { MESSAGES, WARNINGS, type MessageId } from "../../src/diagnostics/messages.ts";

/** Programs with one mistake, each written as "line: marked text". */
const MISTAKES: [id: MessageId, place: string, program: string][] = [
  // Grammar
  ["unexpected", "1: 2", "x = 1 2\nprint(x)"],
  ["unexpected", "1: )", "print(1))"],
  ["missingSymbol", "1: 1", "for i 1 to 3:\n    print(i)"],
  ["missingSymbol", "1: =", "for i = 1 to 3:\n    print(i)"],
  ["missingSymbol", "1: :", "repeat 3:\n    print(1)"],
  ["missingColon", "1: ", "if true\n    print(1)"],
  ["missingBlock", "1: :", "if true:\nprint(1)"],
  ["blockOnSameLine", "1: print(1)", "if true: print(1)"],
  ["unexpectedIndent", "2:     ", "x = 1\n    print(x)"],
  ["missingValue", "1: ", "x ="],
  ["missingValue", "1: )", "print(1 + )"],
  ["missingName", "1: 5", "fn 5():\n    pass"],
  ["reservedWord", "1: repeat", "repeat = 5"],
  ["reservedWord", "1: if", "fn if():\n    pass"],
  ["cannotAssign", "1: 1 + 2", "1 + 2 = 3"],
  ["useDoubleEquals", "2: =", "x = 1\nif x = 1:\n    print(x)"],
  ["chainedComparison", "2: 0 < x <", "x = 1\nprint(0 < x < 3)"],
  ["withoutIf", "1: else", "else:\n    print(1)"],
  ["definitionInside", "2: fn", "if true:\n    fn f():\n        pass"],
  ["missingBrackets", "1: print", 'print "hello"'],
  ["textPrefix", "1: f", 'print(f"{1}")'],
  ["noImport", "1: import", "import math"],
  // Names
  ["unknownName", "1: apples", "print(apples)"],
  ["similarName", "2: totl", "total = 1\nprint(totl, total)"],
  ["noNone", "1: None", "x = None\nprint(x)"],
  ["noSelf", "4: self", "class A:\n    x\n    fn f():\n        return self.x\nprint(A(1).f())"],
  ["nameTaken", "3: f", "fn f():\n    pass\nf = 1\nf()"],
  ["nameIsBuiltin", "1: print", "print = 1"],
  ["nameIsField", "3: x", "class A:\n    x\n    fn f(x):\n        return x\nprint(A(1).f(2))"],
  ["notAClass", "1: B", "class A(B):\n    x\nprint(A(1))"],
  ["parentCycle", "1: A", "class A(B):\n    x\nclass B(A):\n    y\nprint(1)"],
  ["notAValue", "3: f", "fn f():\n    return 1\nprint(f)\nprint(f())"],
  ["returnOutside", "1: return 1", "return 1"],
  ["jumpOutside", "1: break", "break"],
  ["jumpOutOfTogether", "3: break", "while true:\n    together:\n        break\n        print(1)"],
  // Kinds
  ["noValueYet", "4: y", "x = 1\nif x > 0:\n    y = 1\nprint(y)"],
  ["functionNeedsValue", "3: f()", "fn f():\n    return y\nprint(f())\ny = 1\nprint(y)"],
  ["textAndNumber", '2: "a" + x', 'x = 1\nprint("a" + x)'],
  ["cannotCombine", "1: [1] * 2", "print([1] * 2)"],
  ["cannotCombine", '1: 1 < "a"', 'print(1 < "a")'],
  ["wrongKind", "1: 5", "print(len(5))"],
  ["wrongKind", '1: "a"', 'print([1]["a"])'],
  ["wrongKind", "1: [1]", "print({[1]: 2})"],
  ["notYesOrNo", "2: x", "x = 1\nif x:\n    print(x)"],
  ["noResult", "3: f()", "fn f():\n    print(1)\nx = f()\nprint(x)"],
  ["notAlwaysResult", "4: f(1)", "fn f(a):\n    if a > 1:\n        return a\nprint(f(1))"],
  ["cannotCall", "2: x", "x = 1\nprint(x(1))"],
  ["wrongCount", "3: f(1, 2)", "fn f(a):\n    return a\nprint(f(1, 2))"],
  ["noMember", "1: swim", "[1].swim()"],
  ["similarMember", "4: nam", 'class A:\n    name\na = A("x")\nprint(a.nam)'],
  ["similarMember", "1: append", "[1].append(2)"],
  ["memberIsMethod", "6: f", "class A:\n    x\n    fn f():\n        return x\na = A(1)\nprint(a.f)\nprint(a.f())"],
  ["notADictionary", "1: [1]", "for a, b in [1]:\n    print(a, b)"],
  ["textMustReturnText", "3: text", "class A:\n    x\n    fn text():\n        return x\nprint(A(1))"],
  // Together
  ["bothChange", "4: x = 2", "x = 0\ntogether:\n    x = 1\n    x = 2\nprint(x)"],
  ["oneChangesOther", "4: y = x", "x = 0\ntogether:\n    x = 1\n    y = x\nprint(x, y)"],
  ["bothAsk", "3: b = input()", "together:\n    a = input()\n    b = input()\nprint(a, b)"],
  ["maybeSameObject", "5: add(b)", "a = [1]\nb = a\ntogether:\n    add(a)\n    add(b)\nfn add(list):\n    list.add(1)"],
  ["maybeSameObject", "5: a.add(3)", "a = [1]\nfn f(b):\n    together:\n        b.add(2)\n        a.add(3)\nf(a)\nprint(a)"],
  ["bothChange", "5: a.add(3)", "a = [1]\nfn f():\n    together:\n        a.add(2)\n        a.add(3)\nf()\nprint(a)"],
  // Hints
  ["unusedVariable", "1: x", "x = 1"],
  ["unusedSimilar", "2: totl", "total = 1\ntotl = 2\nprint(total)"],
  ["unusedValue", "1: 1 + 2", "1 + 2"],
  ["neverEqual", '1: 1 == "1"', 'print(1 == "1")'],
  ["neverCalled", "1: f", "fn f(a):\n    return a"],
];

/** What `understand` finds, in the same form as the table above. */
function find(program: string): { id: MessageId; place: string }[] {
  const { source, diagnostics } = understand("test.qulf", program);
  return diagnostics.map(({ id, span }) => ({
    id,
    place: `${source.lineAt(span.start)}: ${source.text.slice(span.start, span.end)}`,
  }));
}

for (const [id, place, program] of MISTAKES) {
  test(`finds ${id} in ${JSON.stringify(program)}`, () => {
    const found = find(program);
    assert.deepEqual(found, [{ id, place }]);
    assert.equal(understand("test.qulf", program).checked !== undefined, WARNINGS.has(id));
  });
}

test("every message about grammar, names and kinds is tested", () => {
  const ids = Object.keys(MESSAGES) as MessageId[];
  const expected = ids.slice(ids.indexOf("unexpected"), ids.indexOf("divisionByZero"));
  const tested = new Set(MISTAKES.map(([id]) => id));
  assert.deepEqual(expected.filter((id) => !tested.has(id)), []);
});

test("one mistake does not hide others, or cause more", () => {
  assert.deepEqual(find('x = apples\nprint(x + 1)\nprint("a" + 1)\nfor i in x:\n    print(i * 2)'), [
    { id: "unknownName", place: "1: apples" },
  ]);
  assert.deepEqual(find("class A:\n    x\n        y\n        z\n    w\nprint(A(1, 2))\nprint(1 +)"), [
    { id: "unexpectedIndent", place: "3:         " },
    { id: "missingValue", place: "7: )" },
  ]);
  assert.deepEqual(
    find('x = 1 +\ny = 2\nif y\n    print(y)\nprint(y))').map(({ id }) => id),
    ["missingValue", "missingColon", "unexpected"],
  );
});

test("a mistake is found even if its own result changes the same list", () => {
  for (const program of ['a = [1]\na.add("x")\na[0] += 1', 'd = {1: 2}\nd[1] = "b"\nd[1] = d[1] + 1', 'x = 1\nrepeat 2 times:\n    x = "a" + x']) {
    assert.deepEqual(find(program).map(({ id }) => id), ["textAndNumber"]);
  }
});

const ACCEPTED: Record<string, string> = {
  "a variable changes its kind": 'x = 1\nprint(x + 1)\nx = "a"\nprint(x + "b")',
  "`is` tells what a value is": 'for x in [1, "a"]:\n    if x is Text:\n        print(x + "b")\n    else:\n        print(x + 1)',
  "`is not` and `and` do, too": 'x = [1, "a"][0]\nif x is not Text and x > 0:\n    print(x + 1)',
  "`continue` ends a path": 'for x in [1, "a"]:\n    if x is Text:\n        continue\n    print(x + 1)',
  "a value on every path": "x = 1\nif x > 0:\n    y = 1\nelse:\n    y = 2\nprint(y)",
  "two lines use different lists": "a = []\nb = []\ntogether:\n    a.add(1)\n    b.add(2)\nprint(a, b)",
  "two lines only read": "a = [1]\ntogether:\n    x = sum(a)\n    y = len(a)\nprint(x, y)",
  "endless recursion is still checked": "fn f(x):\n    return f([x])\nprint(1)\nif 1 > 2:\n    f(1)",
  "definitions may come later": "print(f())\nfn f():\n    return A(1).x\nclass A:\n    x",
};
for (const [name, program] of Object.entries(ACCEPTED)) {
  test(`accepts: ${name}`, () => assert.deepEqual(find(program), []));
}

test("a mistake inside a function says which use causes it", () => {
  const { diagnostics } = understand("test.qulf", 'fn f(a):\n    return a + 1\nprint(f(1))\nprint(f("x"))');
  assert.equal(diagnostics[0]?.note?.en, "This happens when f is used on line 4.");
});
