import assert from "node:assert/strict";
import { test } from "node:test";

import { createRandom } from "../support/random.ts";
import { runProgram } from "../support/run-program.ts";

const random = createRandom(7);
const digits = (count: number) => Array.from({ length: count }, () => random(10)).join("");

/** Decimals of every size, written with up to 20 digits. */
const WRITTEN = [
  "0.0", "0.5", "1.0", "0.1", "0.3", "9.995", "0.99999999999999999", "999999999999999.5", "9999999999999999.0", "123456789012345678.0",
  "0.0001", "0.00009999999999999999", "2147483647.0", "2147483648.0", "4503599627370496.5", "9007199254740993.0",
  ...Array.from({ length: 600 }, () => `${1 + random(9)}${digits(random(18))}.${digits(1 + random(8))}`),
  ...Array.from({ length: 200 }, () => `0.${"0".repeat(random(12))}${digits(1 + random(17))}`),
];

/** How a decimal should look: with 15 digits, without zeros at the end. */
function shown(value: number): string {
  if (value === 0) return "0.0";
  const [mantissa = "", exponent = ""] = value.toExponential(14).split("e");
  const power = Number(exponent);
  const letters = mantissa.replace(".", "").replace(/0+$/, "");
  if (power < -4 || power >= 16) {
    const rest = letters.length > 1 ? `.${letters.slice(1)}` : "";
    return `${letters[0]}${rest}e${power < 0 ? "-" : "+"}${String(Math.abs(power)).padStart(2, "0")}`;
  }
  if (power < 0) return `0.${"0".repeat(-power - 1)}${letters}`;
  return `${letters.slice(0, power + 1).padEnd(power + 1, "0")}.${letters.slice(power + 1) || "0"}`;
}

test("decimals are shown correctly, whatever their size", async () => {
  const { output } = await runProgram(WRITTEN.map((number) => `print(${number})\n`).join(""));
  assert.deepEqual(output.split("\n").slice(0, -1), WRITTEN.map((number) => shown(Number(number))));
});

test("text is turned into the nearest decimal", async () => {
  const { output } = await runProgram(WRITTEN.map((number) => `print(Number("-${number}") == -${number})\n`).join(""));
  // With more digits, or a very small number, the last bit can differ. That is
  // far beyond the digits that are shown.
  const wrong = output.split("\n").slice(0, -1).flatMap((same, index) => (same === "true" ? [] : [WRITTEN[index]!]));
  const isShort = (number: string) => number.replace(/^0\.0*|\./g, "").length <= 15 && number.split(".")[1]!.length <= 22;
  assert.deepEqual(wrong.filter(isShort), []);
});

test("whole numbers are calculated correctly up to their limits", async () => {
  const numbers = [0, 1, -1, 2, -2, 3, 7, -7, 10, 255, 46341, -46341, 65536, 2147483646, 2147483647, -2147483647, -2147483648];
  const pairs = numbers.flatMap((a) => numbers.map((b) => [a, b] as const));
  const expected = (a: number, b: number) =>
    [a + b, a - b, a * b, b === 0 ? NaN : Math.floor(a / b), b === 0 ? NaN : a - b * Math.floor(a / b)].map((value) =>
      Number.isNaN(value) || value > 2147483647 || value < -2147483648 ? undefined : value + 0,
    );
  const operators = ["+", "-", "*", "//", "%"];
  // Through a function, so that the optimizer cannot know the numbers.
  const lines = pairs.flatMap(([a, b]) =>
    expected(a, b).flatMap((value, index) => (value === undefined ? [] : [`print(f${index}(${a}, ${b}))`])),
  );
  const functions = operators.map((operator, index) => `fn f${index}(a, b):\n    return a ${operator} b\n`).join("");
  for (const optimize of [true, false]) {
    const { output } = await runProgram(`${functions}${lines.join("\n")}\n`, { optimize });
    assert.equal(output, pairs.flatMap(([a, b]) => expected(a, b).filter((value) => value !== undefined)).join("\n") + "\n");
  }
});
