import { createRandom } from "./random.ts";

/** A program written in two languages. Both must print the same. */
export interface Twin {
  readonly qulf: string;
  readonly python: string;
}

type Kind = "whole" | "decimal" | "number" | "text" | "bool" | "wholes" | "mixed" | "dictionary" | "point";
type Pair = readonly [qulf: string, python: string];

interface FunctionInfo {
  readonly name: string;
  readonly parameters: readonly Kind[];
  readonly result: Kind;
}

/** Makes random programs in Qulf, together with the same program in Python. */
export function randomTwin(seed: number): Twin {
  return new Generator(seed).program();
}

const KINDS: readonly Kind[] = ["whole", "whole", "decimal", "number", "text", "bool", "wholes", "mixed", "dictionary", "point"];
const SIMPLE: readonly Kind[] = ["whole", "decimal", "text", "bool"];

/** `{{` would be a real brace, so a dictionary inside text needs something around it. */
const inText = (expression: string): string => (expression.startsWith("{") ? `(${expression})` : expression);

class Generator {
  readonly #random: (limit: number) => number;
  readonly #qulf: string[] = [];
  readonly #python: string[] = [];
  readonly #functions: FunctionInfo[] = [];
  #variables = new Map<string, Kind>();
  #names = 0;
  #inset = 0;
  #result: Kind | undefined;
  /** Whether `break` and `continue` are allowed here. */
  #isInLoop = false;

  constructor(seed: number) {
    this.#random = createRandom(seed + 1);
  }

  program(): Twin {
    this.#line(["class Point:", "class Point:"]);
    this.#qulf.push("    x", "    y", "    seen = []", "", "    fn move(by):", "        x += by", "        seen.add(x)", "        return x + y");
    this.#python.push(
      "    def __init__(self, x, y):", "        self.x = x", "        self.y = y", "        self.seen = []",
      "    def move(self, by):", "        self.x = add(self.x, by)", "        self.seen.append(self.x)", "        return add(self.x, self.y)",
      "    def __eq__(self, o):", "        return self.x == o.x and self.y == o.y and self.seen == o.seen",
    );
    for (let count = this.#random(4); count > 0; count--) this.#function();
    this.#variables = new Map();
    this.#block(6 + this.#random(14), 3);
    for (const [name] of this.#variables) this.#line([`print(${name})`, `out(${name})`]);
    return { qulf: `${this.#qulf.join("\n")}\n`, python: `${this.#python.join("\n")}\n` };
  }

  // -------------------------------------------------------------- choices

  #pick<T>(options: readonly T[]): T {
    return options[this.#random(options.length)]!;
  }

  #line([qulf, python]: Pair): void {
    this.#qulf.push("    ".repeat(this.#inset) + qulf);
    this.#python.push("    ".repeat(this.#inset) + python);
  }

  #newName(prefix: string): string {
    this.#names += 1;
    return `${prefix}${this.#names}`;
  }

  #variable(kinds: readonly Kind[]): string | undefined {
    const fitting = [...this.#variables].filter(([, kind]) => kinds.includes(kind));
    return fitting.length === 0 ? undefined : this.#pick(fitting)[0];
  }

  // ----------------------------------------------------------- statements

  #function(): void {
    const parameters = Array.from({ length: this.#random(7) }, () => this.#pick(KINDS));
    const info = { name: this.#newName("f"), parameters, result: this.#pick(KINDS) };
    const names = parameters.map(() => this.#newName("p"));
    this.#line([`fn ${info.name}(${names.join(", ")}):`, `def ${info.name}(${names.join(", ")}):`]);
    this.#variables = new Map(names.map((name, index) => [name, parameters[index]!]));
    this.#result = info.result;
    this.#inset += 1;
    this.#block(1 + this.#random(6), 2);
    const [qulf, python] = this.#expression(info.result, 2);
    this.#line([`return ${qulf}`, `return ${python}`]);
    this.#inset -= 1;
    this.#result = undefined;
    this.#functions.push(info);
  }

  #block(size: number, depth: number): void {
    for (let count = 0; count < size; count++) this.#statement(depth);
  }

  /** A block inside another one. Variables it creates cannot be used after it. */
  #inner(depth: number, isInLoop: boolean, first?: Pair): void {
    const outside = { variables: this.#variables, isInLoop: this.#isInLoop };
    this.#variables = new Map(this.#variables);
    this.#isInLoop = isInLoop;
    this.#inset += 1;
    if (first) this.#line(first);
    this.#block(1 + this.#random(3), depth - 1);
    this.#inset -= 1;
    this.#variables = outside.variables;
    this.#isInLoop = outside.isInLoop;
  }

  #statement(depth: number): void {
    const choice = this.#random(depth > 0 ? 17 : 10);
    switch (choice) {
      case 0:
      case 1:
      case 2:
        return this.#assign();
      case 3: {
        const [qulf, python] = this.#expression(this.#pick(KINDS), 2);
        return this.#line([`print(${qulf})`, `out(${python})`]);
      }
      case 4: {
        const [a, b] = [this.#expression(this.#pick(KINDS), 1), this.#expression(this.#pick(KINDS), 1)];
        return this.#line([`print("{${inText(a[0])}} and {${inText(b[0])}}", 7)`, `out(show(${a[1]}) + " and " + show(${b[1]}), 7)`]);
      }
      case 5: {
        const name = this.#variable(["whole", "decimal", "number"]);
        if (name === undefined) return this.#assign();
        const kind = this.#variables.get(name)!;
        const [operator, python] = this.#pick([["+=", "add"], ["-=", "sub"], ["*=", "mul"]] as const);
        const value = this.#expression(kind === "whole" ? "whole" : "decimal", 1);
        return this.#line([`${name} ${operator} ${value[0]}`, `${name} = ${python}(${name}, ${value[1]})`]);
      }
      case 6: {
        const list = this.#variable(["wholes", "mixed"]);
        if (list === undefined) return this.#assign();
        const kind = this.#variables.get(list) === "wholes" ? "whole" : this.#pick(KINDS.filter((each) => each !== "mixed"));
        const [qulf, python] = this.#expression(kind, 1);
        if (this.#random(8) > 0) return this.#line([`${list}.add(${qulf})`, `${list}.append(${python})`]);
        const index = this.#expression("whole", 1);
        if (this.#variables.get(list) === "wholes" && this.#random(2) === 0) {
          this.#line([`${list}[${index[0]} % 3] += ${qulf}`, `at(${list}, mod(${index[1]}, 3))`]);
          return this.#line(["pass", `${list}[mod(${index[1]}, 3)] = add(${list}[mod(${index[1]}, 3)], ${python})`]);
        }
        return this.#line([`${list}[${index[0]} % 5] = ${qulf}`, `put(${list}, mod(${index[1]}, 5), ${python})`]);
      }
      case 7: {
        const dictionary = this.#variable(["dictionary"]);
        if (dictionary === undefined) return this.#assign();
        const key = this.#expression(this.#pick(["whole", "text"]), 1);
        if (this.#random(15) === 0) return this.#line([`${dictionary}.remove(${key[0]})`, `drop(${dictionary}, ${key[1]})`]);
        const value = this.#expression(this.#pick(SIMPLE), 1);
        return this.#line([`${dictionary}[${key[0]}] = ${value[0]}`, `${dictionary}[${key[1]}] = ${value[1]}`]);
      }
      case 8: {
        const point = this.#variable(["point"]);
        if (point === undefined) return this.#assign();
        const [qulf, python] = this.#expression(this.#pick(["whole", "decimal"]), 1);
        if (this.#random(3) === 0) return this.#line([`${point}.y = ${qulf}`, `${point}.y = ${python}`]);
        if (this.#random(2) === 0) return this.#line([`${point}.y -= ${qulf}`, `${point}.y = sub(${point}.y, ${python})`]);
        return this.#line([`print(${point}.move(${qulf}))`, `out(${point}.move(${python}))`]);
      }
      case 9: {
        if (this.#isInLoop && this.#random(3) === 0) {
          const [qulf, python] = this.#expression("bool", 1);
          this.#line([`if ${qulf}:`, `if ${python}:`]);
          const word = this.#pick(["break", "continue"]);
          return this.#line([`    ${word}`, `    ${word}`]);
        }
        if (this.#result === undefined || this.#random(3) > 0) return this.#assign();
        const [test, value] = [this.#expression("bool", 1), this.#expression(this.#result, 1)];
        this.#line([`if ${test[0]}:`, `if ${test[1]}:`]);
        return this.#line([`    return ${value[0]}`, `    return ${value[1]}`]);
      }
      case 10:
      case 11: {
        const [qulf, python] = this.#expression("bool", 2);
        this.#line([`if ${qulf}:`, `if ${python}:`]);
        this.#inner(depth, this.#isInLoop);
        if (this.#random(3) === 0) {
          const other = this.#expression("bool", 1);
          this.#line([`elif ${other[0]}:`, `elif ${other[1]}:`]);
          this.#inner(depth, this.#isInLoop);
        }
        if (this.#random(2) === 0) return;
        this.#line(["else:", "else:"]);
        return this.#inner(depth, this.#isInLoop);
      }
      case 12: {
        const name = this.#newName("i");
        const start = this.#random(9) - 4;
        const [qulf, python] = this.#random(2) === 0 ? this.#expression("whole", 0) : this.#constant("whole");
        this.#line([`for ${name} in ${start} to ${qulf} % 6:`, `for ${name} in limited(range(${start}, mod(${python}, 6) + 1)):`]);
        return this.#withVariable(name, "whole", depth);
      }
      case 13: {
        const list = this.#variable(["wholes"]);
        if (list === undefined) return this.#assign();
        const name = this.#newName("i");
        this.#line([`for ${name} in ${list} + [3, 4]:`, `for ${name} in limited(${list} + [3, 4]):`]);
        return this.#withVariable(name, "whole", depth);
      }
      case 14: {
        const times = this.#random(5);
        this.#line([`repeat ${times} times:`, `for _ in limited(range(${times})):`]);
        return this.#inner(depth, true);
      }
      case 15: {
        const name = this.#newName("n");
        const count = this.#random(6);
        this.#line([`${name} = ${count}`, `${name} = ${count}`]);
        const [qulf, python] = this.#expression("bool", 1);
        this.#line([`while ${name} > 0 and (${qulf} or ${name} > 2):`, `while work() and ${name} > 0 and (${python} or ${name} > 2):`]);
        return this.#inner(depth, true, [`${name} -= 1`, `${name} -= 1`]);
      }
      default: {
        const list = this.#variable(["mixed"]);
        if (list === undefined) return this.#assign();
        // Every kind of value gets what only it can do.
        const name = this.#newName("t");
        this.#line([`for ${name} in ${list}:`, `for ${name} in list(${list}):`]);
        this.#inset += 1;
        this.#line([`if ${name} is Number:`, `if type(${name}) in (int, float):`]);
        this.#line([`    print(${name} * 2 - 1)`, `    out(sub(mul(${name}, 2), 1))`]);
        this.#line([`elif ${name} is Text or ${name} is List or ${name} is Dictionary:`, `elif type(${name}) in (str, list, dict):`]);
        this.#line([`    print("size {len(${name})}")`, `    out("size " + str(len(${name})))`]);
        this.#line([`elif ${name} is Point:`, `elif type(${name}) is Point:`]);
        this.#line([`    print(${name}.x)`, `    out(${name}.x)`]);
        this.#line([`elif ${name}:`, `elif ${name}:`]);
        this.#line([`    print("yes")`, `    out("yes")`]);
        this.#inset -= 1;
      }
    }
  }

  #withVariable(name: string, kind: Kind, depth: number): void {
    this.#variables.set(name, kind);
    this.#inner(depth, true);
    this.#variables.delete(name);
  }

  #assign(): void {
    // Changing the kind of a variable is only safe where nothing else can follow.
    const known = this.#random(2) === 0 ? this.#variable(KINDS) : undefined;
    const name = known ?? this.#newName("v");
    const canChange = known === undefined || (this.#inset === 0 && this.#random(3) === 0);
    const kind = canChange ? this.#pick(KINDS) : this.#variables.get(name)!;
    const [qulf, python] = this.#expression(kind, 3);
    this.#line([`${name} = ${qulf}`, `${name} = ${python}`]);
    this.#variables.set(name, kind);
  }

  // ---------------------------------------------------------- expressions

  #expression(kind: Kind, depth: number): Pair {
    const choice = this.#random(10);
    const variable = this.#variable(kind === "number" ? ["whole", "decimal", "number"] : [kind]);
    if (variable !== undefined && choice < (depth > 0 ? 3 : 8)) return [variable, variable];
    if (depth <= 0) return this.#constant(kind);

    const callable = this.#functions.filter(({ result }) => result === kind);
    if (callable.length > 0 && choice === 3) {
      const info = this.#pick(callable);
      const given = info.parameters.map((parameter) => this.#expression(parameter, 0));
      return [`${info.name}(${given.map(([q]) => q).join(", ")})`, `${info.name}(${given.map(([, p]) => p).join(", ")})`];
    }
    const make = (part: Kind) => this.#expression(part, depth - 1);
    const both = (operator: string, a: Pair, b: Pair): Pair => [`(${a[0]} ${operator} ${b[0]})`, `(${a[1]} ${operator} ${b[1]})`];
    const call = (operator: string, name: string, a: Pair, b: Pair): Pair => [`(${a[0]} ${operator} ${b[0]})`, `${name}(${a[1]}, ${b[1]})`];

    switch (kind) {
      case "whole": {
        const part = this.#random(9);
        const texts = this.#variable(["text", "wholes", "mixed", "dictionary"]);
        if (part === 0 && texts !== undefined) return [`len(${texts})`, `len(${texts})`];
        const list = this.#variable(["wholes"]);
        if (part === 1 && list !== undefined) return [`sum(${list})`, `total(${list})`];
        if (part === 2 && list !== undefined && this.#random(4) === 0) {
          const index = this.#random(5) - 2;
          return [`${list}[${index}]`, `at(${list}, ${index})`];
        }
        if (part === 3) {
          const [qulf, python] = make("whole");
          return [`(-${qulf})`, `sub(0, ${python})`];
        }
        const [operator, name] = this.#pick([["+", "add"], ["-", "sub"], ["*", "mul"], ["//", "down"], ["%", "mod"]] as const);
        return call(operator, name, make("whole"), this.#divisor(operator) ?? make("whole"));
      }
      case "decimal": {
        const [operator, name] = this.#pick([["+", "add"], ["-", "sub"], ["*", "mul"], ["/", "div"], ["%", "mod"]] as const);
        if (operator === "/") {
          return call(operator, name, make(this.#pick(["whole", "decimal", "number"])), this.#divisor(operator) ?? make("decimal"));
        }
        const sides = [make("decimal"), make(this.#pick(["whole", "decimal", "number"]))] as const;
        return this.#random(2) === 0 ? call(operator, name, sides[0], sides[1]) : call(operator, name, sides[1], sides[0]);
      }
      case "number": {
        const [operator, name] = this.#pick([["+", "add"], ["-", "sub"], ["*", "mul"], ["%", "mod"]] as const);
        return this.#random(3) === 0 ? make(this.#pick(["whole", "decimal"])) : call(operator, name, make("number"), this.#divisor(operator) ?? make("number"));
      }
      case "text": {
        const part = this.#random(4);
        if (part === 0) return call("+", "join", make("text"), make("text"));
        if (part === 1) {
          const [qulf, python] = make(this.#pick(KINDS));
          return [`Text(${qulf})`, `show(${python})`];
        }
        const [a, b] = [make(this.#pick(KINDS)), make(this.#pick(SIMPLE))];
        return [`"<{${inText(a[0])}} ሀ {${inText(b[0])}}>"`, `("<" + show(${a[1]}) + " ሀ " + show(${b[1]}) + ">")`];
      }
      case "bool": {
        const part = this.#random(8);
        if (part === 0) return both(this.#pick(["and", "or"]), make("bool"), make("bool"));
        if (part === 1) {
          const [qulf, python] = make("bool");
          return [`(not ${qulf})`, `(not ${python})`];
        }
        if (part === 2) return both(this.#pick(["<", "<=", ">", ">=", "==", "!="]), make("text"), make("text"));
        if (part === 3) return both(this.#pick(["in", "not in"]), make("whole"), make("wholes"));
        if (part === 4) return both(this.#pick(["in", "not in"]), make("text"), make("text"));
        if (part === 5) {
          const same = this.#pick(["wholes", "dictionary", "point", "text"] as const);
          return both(this.#pick(["==", "!="]), make(same), make(same));
        }
        const numbers = ["whole", "decimal", "number"] as const;
        return both(this.#pick(["<", "<=", ">", ">=", "==", "!="]), make(this.#pick(numbers)), make(this.#pick(numbers)));
      }
      case "wholes":
        if (this.#random(4) === 0) return call("+", "join", make("wholes"), make("wholes"));
        return this.#list(() => make("whole"));
      case "mixed":
        return this.#list(() => make(this.#pick(KINDS)));
      case "dictionary": {
        const entries = Array.from({ length: this.#random(4) }, () => [make(this.#pick(["whole", "text"])), make(this.#pick(SIMPLE))] as const);
        const write = (side: 0 | 1) => `{${entries.map(([key, value]) => `${key[side]}: ${value[side]}`).join(", ")}}`;
        return [write(0), write(1)];
      }
      case "point": {
        const [a, b] = [make(this.#pick(["whole", "decimal"])), make(this.#pick(["whole", "decimal"]))];
        return [`Point(${a[0]}, ${b[0]})`, `Point(${a[1]}, ${b[1]})`];
      }
    }
  }

  /** Mostly something that is not zero, so that programs do not stop too early. */
  #divisor(operator: string): Pair | undefined {
    if (operator === "+" || operator === "-" || this.#random(12) === 0) return undefined;
    const number = operator === "*" ? this.#pick(["2", "3", "-1", "0"]) : this.#pick(["2", "3", "7", "8", "10", "-4", "-7", "1", "-1"]);
    return [number, number];
  }

  #list(make: () => Pair): Pair {
    const items = Array.from({ length: this.#random(5) }, make);
    return [`[${items.map(([qulf]) => qulf).join(", ")}]`, `[${items.map(([, python]) => python).join(", ")}]`];
  }

  #constant(kind: Kind): Pair {
    const same = (text: string): Pair => [text, text];
    switch (kind) {
      case "whole":
        return same(String(this.#pick([0, 1, 2, 3, 4, 5, 7, 8, 10, 100, 1000, this.#pick([40000, 65536, 2147483647]), this.#random(50)])));
      case "decimal":
        return same(this.#pick(["0.0", "0.5", "1.0", "0.1", "2.5", "3.75", "100.25", "0.001", "12345.678", "1000000.0", `${this.#random(99)}.${this.#random(999)}`]));
      case "number":
        return this.#constant(this.#pick(["whole", "decimal"]));
      case "text":
        return same(this.#pick(['""', '"a"', '"ab"', '"b"', '"ሰላም"', '"ቁ"', '"hello world"']));
      case "bool":
        return this.#pick([["true", "True"], ["false", "False"]] as const);
      case "wholes":
        return this.#list(() => this.#constant("whole"));
      case "mixed":
        return this.#list(() => this.#constant(this.#pick(SIMPLE)));
      case "dictionary":
        return this.#pick([["{}", "{}"], ['{"a": 1, 2: "b"}', '{"a": 1, 2: "b"}']] as const);
      case "point":
        return this.#pick([["Point(1, 2)", "Point(1, 2)"], ["Point(0.5, 3)", "Point(0.5, 3)"]] as const);
    }
  }
}
