import { readdirSync, readFileSync } from "node:fs";

import { lex } from "../../src/lexer/lexer.ts";
import { createRandom } from "./random.ts";

const folder = new URL("../../examples/", import.meta.url);

/** All correct example programs, and one that uses everything else the language has. */
export const PROGRAMS: readonly string[] = [
  ...["en/", "am/"].flatMap((language) =>
    readdirSync(new URL(language, folder))
      .filter((name) => !name.startsWith("mistake_"))
      .map((name) => readFileSync(new URL(language + name, folder), "utf8")),
  ),
  `class Shape:
    name
    sides = [1, 2.5]
    fn size():
        return sum(sides)
    fn grow(by):
        for i in 0 to len(sides) - 1:
            sides[i] *= by
        return size()
class Square(Shape):
    side = 2
    fn size():
        return side * side
    fn text():
        return "{name}: {size()}"
shapes = [Shape("line"), Square("box"), 3, "x"]
total = 0
for shape in shapes:
    if shape is Shape and shape.grow(2) > 1:
        total += shape.size()
    elif shape is not Text:
        continue
found = {"a": 1, 2: [true]}
for key, value in found:
    print(key, value, found.get(key, 0) == value)
n = 3
while n > 0 or not total > 5:
    n -= 1
    if n == 1:
        break
together:
    a = len(found) + n // 2
    b = "{total}"[0]
print(a, b, -n % 5, Number("4") / 3)
`,
];

/** A program with some of its words removed, repeated or swapped with others. */
export function damagedProgram(seed: number): string {
  const random = createRandom(seed);
  const text = PROGRAMS[random(PROGRAMS.length)]!;
  const { tokens } = lex(text);
  const pieces = tokens.map(({ span }, index) => text.slice(index === 0 ? 0 : tokens[index - 1]!.span.end, span.end));
  for (let count = 1 + random(2); count > 0; count--) {
    const [from, to] = [random(pieces.length), random(pieces.length)];
    const choice = random(4);
    if (choice === 0) pieces.splice(from, 1 + random(3));
    else if (choice === 1) pieces.splice(to, 0, pieces[from]!);
    else if (choice === 2) pieces[to] = pieces[from]!;
    else [pieces[from], pieces[to]] = [pieces[to]!, pieces[from]!];
  }
  return pieces.join("");
}
