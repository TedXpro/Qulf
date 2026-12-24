import assert from "node:assert/strict";
import { test } from "node:test";

import { runProgram } from "../support/run-program.ts";

/** Runs a program with and without the optimizer. Both must do the same. */
async function outputOf(text: string, input = ""): Promise<string> {
  const [fast, plain] = await Promise.all([runProgram(text, { input }), runProgram(text, { input, optimize: false })]);
  assert.deepEqual([plain.output, plain.mistakes, plain.exitCode], [fast.output, fast.mistakes, fast.exitCode]);
  assert.equal(fast.mistakes, "");
  return fast.output;
}

/** Expressions, and what `print` shows for them. */
const EXPRESSIONS: Record<string, Record<string, string>> = {
  "whole numbers": {
    "7 // 2": "3", "-7 // 2": "-4", "7 // -2": "-4", "-7 // -2": "3", "8 // -4": "-2",
    "7 % 3": "1", "-7 % 3": "2", "7 % -3": "-2", "-7 % -3": "-1", "-6 % 3": "0",
    "2 + 3 * 4": "14", "(2 + 3) * 4": "20", "10 - 3 - 2": "5", "-2 - -3": "1",
    "2147483647": "2147483647", "-2147483648": "-2147483648", "46340 * 46340": "2147395600",
  },
  "decimal numbers": {
    "5 / 2": "2.5", "4 / 2": "2.0", "0.1 + 0.2": "0.3", "1 / 3": "0.333333333333333", "2 / 3": "0.666666666666667",
    "7.5 // 2": "3", "-7.5 // 2": "-4", "-7.5 % 2": "0.5", "7.5 % -2": "-0.5",
    "2147483647 + 1.0": "2147483648.0", "0.0 * -1": "0.0",
    "1000000000000000.0": "1000000000000000.0", "10000000000000000.0": "1e+16", "0.0001": "0.0001", "0.00001": "1e-05",
    "1234567.0 * 1000000000000.0": "1.234567e+18",
  },
  comparing: {
    "1 == 1.0": "true", "1 < 1.5": "true", "2 != 2": "false", "not 1 > 2": "true", '"a" < "b"': "true", '"b" < "abc"': "false",
    '"" < "a"': "true", "[1, [2]] == [1.0, [2]]": "true", "{1: 2, 3: 4} == {3: 4, 1: 2}": "true", "{1: 2} == {1: 3}": "false",
    "true and not false": "true", "false or false": "false", "3 in [1, 2, 3]": "true", '"ell" in "hello"': "true",
    '"x" not in "hello"': "true", '"" in "a"': "true", '"a" in {"a": 1}': "true", "2.0 in {2: 1}": "true",
    "1 is Whole": "true", "1 is Number": "true", "1 is not Text": "true", "1 is Object": "true", "[] is List": "true",
  },
  text: {
    '"a" + "b"': "ab", 'len("ሰላም")': "3", '"ሰላም"[1]': "ላ", '"ሰላም"[-1]': "ም", '"{1 + 1} and {{x}}"': "2 and {x}",
    '"tab\\tquote\\"backslash\\\\"': 'tab\tquote"backslash\\', "Text(2.0)": "2.0", "Text([1])": "[1]", '"{"{1}"}"': "1",
  },
  numbers: {
    'Number("42")': "42", 'Number(" -7 ")': "-7", 'Number("+5")': "5", 'Number("2.50")': "2.5", 'Number(".5")': "0.5",
    'Number("2147483648")': "2147483648.0", 'Number("-2147483648")': "-2147483648", "Number(3)": "3", "Number(2.5)": "2.5",
  },
  "lists and dictionaries": {
    "[1, 2.0, \"a\", true, []]": '[1, 2.0, "a", true, []]', "[1] + [2]": "[1, 2]", "[[1, 2], [3]][0][1]": "2", "len([1, 2])": "2",
    "sum([1, 2, 3])": "6", "sum([1, 2.5])": "3.5", "sum([])": "0", '{"a": 1}["a"]': "1", '{"a": 1}.get("b", 0)': "0",
    '{"a": 1}.get("a", 0)': "1", '{1: "a", "b": [2]}': '{1: "a", "b": [2]}', "{1: 1, 1: 2}": "{1: 2}", "len({1: 1})": "1",
  },
};

for (const [name, expressions] of Object.entries(EXPRESSIONS)) {
  test(`expressions: ${name}`, async () => {
    const all = Object.entries(expressions);
    const output = await outputOf(all.map(([expression]) => `print(${expression})\n`).join(""));
    assert.deepEqual(
      output.split("\n").slice(0, -1).map((shown, index) => [all[index]![0], shown]),
      all,
    );
  });
}

const PROGRAMS: { name: string; program: string; output: string; input?: string }[] = [
  {
    name: "print puts spaces between values, and a line without values is empty",
    program: 'print(1, "a", [2])\nprint()\nprint("b")\n',
    output: "1 a [2]\n\nb\n",
  },
  {
    name: "ranges include their end, and go up only",
    program: "for i in 1 to 3:\n    print(i)\nfor i in 3 to 1:\n    print(i)\nfor i in -1 to 0:\n    print(i)\n",
    output: "1\n2\n3\n-1\n0\n",
  },
  {
    name: "a range can end at the largest whole number",
    program: "for i in 2147483646 to 2147483647:\n    print(i)\n",
    output: "2147483646\n2147483647\n",
  },
  {
    name: "the end of a range is worked out once",
    program: "n = 3\nfor i in 1 to n:\n    n = 10\n    print(i)\nprint(n)\n",
    output: "1\n2\n3\n10\n",
  },
  {
    name: "break and continue belong to the nearest loop",
    program:
      "for i in 1 to 3:\n    for j in 1 to 5:\n        if j == 2:\n            continue\n        if j == 4:\n            break\n        print(i, j)\n    if i == 2:\n        break\n",
    output: "1 1\n1 3\n2 1\n2 3\n",
  },
  {
    name: "the right side of `and` and `or` is only looked at if needed",
    program:
      'fn say(x):\n    print("asked")\n    return x\nprint(false and say(true))\nprint(true or say(true))\nprint(true and say(false))\n',
    output: "false\ntrue\nasked\nfalse\n",
  },
  {
    name: "functions call themselves and each other",
    program:
      "fn fib(n):\n    if n < 2:\n        return n\n    return fib(n - 1) + fib(n - 2)\nprint(fib(20))\nfn even(n):\n    return n == 0 or odd(n - 1)\nfn odd(n):\n    return n != 0 and even(n - 1)\nprint(even(10), even(7))\n",
    output: "6765\ntrue false\n",
  },
  {
    name: "a function works for every kind that can do what it asks",
    program: 'fn add(a, b):\n    return a + b\nprint(add(1, 2), add(1, 0.5), add("a", "b"), add([1], ["x"]))\n',
    output: '3 1.5 ab [1, "x"]\n',
  },
  {
    name: "functions with many parameters of different kinds",
    program:
      "fn f(a, b, c, d, e, g, h, i):\n    return [a, b, c, d, e, g, h, i]\nprint(f(1, 2.5, 3, 4.5, \"x\", 6.5, 7, 8.5))\n",
    output: '[1, 2.5, 3, 4.5, "x", 6.5, 7, 8.5]\n',
  },
  {
    name: "functions read variables of the main program, and their own are separate",
    program: "rate = 2\nx = 1\nfn f():\n    x = 10\n    return x * rate\nprint(f(), x)\nrate = 3\nprint(f(), x)\n",
    output: "20 1\n30 1\n",
  },
  {
    name: "lists are shared, not copied",
    program: "a = [1]\nb = a\nb.add(2)\nfn grow(x):\n    x.add(3)\ngrow(a)\nprint(a, b, a == b)\n",
    output: "[1, 2, 3] [1, 2, 3] true\n",
  },
  {
    name: "removing takes out the first equal item, or the key",
    program: 'a = [1, 2, 1.0, 2]\na.remove(1)\nprint(a)\na.remove(2)\nprint(a)\nd = {"x": 1, "y": 2}\nd.remove("x")\nprint(d, "x" in d)\n',
    output: '[2, 1.0, 2]\n[1.0, 2]\n{"y": 2} false\n',
  },
  {
    name: "items can be changed by their position from both ends",
    program: "a = [1, 2, 3]\na[0] = 2.5\na[-1] += 10\nprint(a)\n",
    output: "[2.5, 2, 13]\n",
  },
  {
    name: "dictionaries keep their order through changes and removals",
    program:
      "d = {}\nfor i in 1 to 100:\n    d[i % 50] = i\nfor i in 1 to 45:\n    d.remove(i)\nd[3] = 0\nd[46] = 1\nprint(d, len(d))\nfor key, value in d:\n    print(key + value)\n",
    output: "{46: 1, 47: 97, 48: 98, 49: 99, 0: 100, 3: 0} 6\n47\n144\n146\n148\n100\n3\n",
  },
  {
    name: "looping over a text gives its letters",
    program: 'for letter in "aሰb":\n    print(letter)\n',
    output: "a\nሰ\nb\n",
  },
  {
    name: "classes: parents first, fresh starting values, replaced methods",
    program:
      'class Animal:\n    name\n    tricks = []\n    fn sound():\n        return "..."\n    fn text():\n        return "{name}: {sound()}"\nclass Dog(Animal):\n    age = 1\n    fn sound():\n        return "Woof"\na = Animal("Cat")\nd = Dog("Rex")\nd.tricks.add("sit")\nprint(a, d, a.tricks, d.tricks, d.age)\nprint([d], d is Animal, a is Dog)\n',
    output: 'Cat: ... Rex: Woof [] ["sit"] 1\n[Rex: Woof] true false\n',
  },
  {
    name: "objects without `text` show their fields, and compare by them",
    program:
      'class Point:\n    x\n    y\nclass Named(Point):\n    name = "?"\nprint(Point(1, 2.5), Named(1, 2))\nprint(Point(1, 2) == Point(1.0, 2), Point(1, 2) == Named(1, 2))\n',
    output: 'Point(x: 1, y: 2.5) Named(x: 1, y: 2, name: "?")\ntrue false\n',
  },
  {
    name: "fields can hold other objects, and change their kind",
    program:
      "class Node:\n    value\n    next = 0\na = Node(1)\nb = Node(2)\na.next = b\nb.next = \"end\"\nprint(a)\nn = a.next\nif n is Node:\n    print(n.value)\n",
    output: 'Node(value: 1, next: Node(value: 2, next: "end"))\n2\n',
  },
  {
    name: "input gives each line, with and without a question",
    program: 'a = input()\nb = input("b? ")\nprint([a, b])\n',
    input: " x \r\nሰላም",
    output: 'b? [" x ", "ሰላም"]\n',
  },
  {
    name: "input_number asks until it gets a number",
    program: 'n = input_number("n: ")\nprint(n + 1)\n',
    input: "abc\n\n1.2.3\n 41 \n",
    output:
      "n: That is not a number. Please try again.\nn: That is not a number. Please try again.\nn: That is not a number. Please try again.\nn: 42\n",
  },
  {
    name: "a program can be written in both languages at once",
    program: 'ዕድሜ = 20\nif ዕድሜ > 18 እና true:\n    አትም("{ዕድሜ}", እውነት)\n',
    output: "20 እውነት\n",
  },
];

for (const { name, program, output, input } of PROGRAMS) {
  test(name, async () => assert.equal(await outputOf(program, input), output));
}
