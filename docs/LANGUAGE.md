# The Qulf language

Version 1, draft. Examples use the English words; every one can also be written with the [Amharic words](KEYWORDS.md).

## A first program

```python
print("Hello")
```

That is the whole program. It runs from the first line to the last. Blocks are formed by indentation, with spaces or tabs but not a mix of both. A comment starts with `#`, and files end in `.qulf`.

## Values

| Kind | Examples |
| --- | --- |
| `Whole` | `7`, `-20` |
| `Decimal` | `3.14`, `2.0` |
| `Text` | `"Hello"` |
| `Bool` | `true`, `false` |
| `List` | `[1, 2, 3]`, `[]` |
| `Dictionary` | `{"coffee": 3.5, "bread": 2}`, `{}` |

### Everything is an Object

All kinds belong to one family, including the classes you write:

```text
Object
├── Number
│   ├── Whole
│   └── Decimal
├── Text
├── Bool
├── List
├── Dictionary
└── your own classes
```

Every `Object` can be printed, put inside text, compared with `==`, and stored in a variable, a list or a dictionary. So a list can hold different kinds together:

```python
things = [7, "coffee", 2.5, true]
```

## Variables

Assigning to a name creates it. You never write what kind of value it holds, and it can hold a different kind later:

```python
age = input("Your age? ")      # Text
age = Number(age)              # now a Number
print("Next year: {age + 1}")
```

The compiler follows every variable through the program and knows what it can hold on each line. It only objects when you do something that cannot work:

```python
print("Total: " + 100)         # error: joining text and a number
```

When a value could be one of several kinds, check it with `is`. Inside that block, the compiler knows what it is:

```python
for thing in things:
    if thing is Number:
        print(thing * 2)
    elif thing is Text:
        print("{thing} has {len(thing)} letters")
```

This works for variables. To check a field or an item, put it in a variable first.

The compiler also reports a variable that is used before it has a value. If a variable is given a value but never used, it warns, and suggests a similar name in case it was a spelling mistake.

## Text

Text goes between double quotes, on one line. Anything inside `{ }` is worked out and placed in the text. No special letter is needed in front:

```python
print("{name} is {age} years old")
```

Write `{{` and `}}` for real braces. `\n` is a new line, `\t` a tab, `\"` a quote and `\\` a backslash.

## Working with values

From loosest to tightest:

| Operators | Meaning |
| --- | --- |
| `or`, `and`, `not` | the right side is only looked at if needed |
| `==` `!=` `<` `<=` `>` `>=` | comparing |
| `is`, `is not` | the same as `==` and `!=`; followed by a kind, they check the kind |
| `in`, `not in` | whether a list, text or dictionary contains something |
| `+` `-` | `+` also joins two texts or two lists |
| `*` `/` `//` `%` | `/` gives a decimal, so `5 / 2` is `2.5`; `//` rounds down to a whole number; `%` is the remainder |
| `-x` | |

`total += 5` is short for `total = total + 5`. The same works with `-=`, `*=` and `/=`.

A `Whole` goes from -2147483648 to 2147483647. Calculating with a `Whole` and a `Decimal` gives a `Decimal`. `%` has the sign of the number after it, so `-1 % 7` is `6`.

Decimals are shown with up to 15 digits, and always with a point: `0.1 + 0.2` shows `0.3`, and `4 / 2` shows `2.0`. Very large and very small ones are shown as in `1e+16`, which is 1 with 16 zeros.

## Choosing and repeating

```python
if x > 10:
    print("large")
elif x > 5:
    print("medium")
else:
    print("small")

repeat 3 times:
    print("Hi")

for i in 1 to 10:              # 1, 2, ... 10: the end is included
    print(i)

for name in names:
    print(name)

while x > 0:
    x -= 1
```

A condition must be `true` or `false`. For a number, compare it with something, as in `x > 0`.

If the end of a range is before its start, the loop does not run. `break`, `continue` and `pass` work as in Python.

## Functions

```python
fn greet(name):
    print("Hello {name}")

fn add(a, b):
    return a + b
```

`add` works for anything that can be added, so `add(1, 2)` and `add("a", "b")` are both fine. The compiler checks each way a function is used.

A function can read variables of the main program. Variables it creates are its own.

## Lists and dictionaries

```python
names = ["Sara", "Abebe"]
names.add("Lily")
print(names[0])                # Sara: counting starts at 0
print(names[-1])               # Lily: negative counts from the end

prices = {"coffee": 3.5, "bread": 2}
prices["milk"] = 1.25
if "tea" not in prices:
    print("No tea today")
for item, price in prices:
    print("{item} costs {price}")
```

| | List | Dictionary |
| --- | --- | --- |
| `x.add(value)` | adds to the end | |
| `x.remove(value)` | removes the first one that is equal | removes that key |
| `x.get(key, other)` | | the value, or `other` if the key is missing |

The keys of a dictionary can be `Text`, numbers or `Bool`. They stay in the order in which they were added.

## Classes

```python
class Person:
    name
    age

    fn birthday():
        age += 1

    fn text():
        return "{name} ({age})"

class Student(Person):
    grades = []

sara = Student("Sara", 21)
sara.birthday()
sara.grades.add(90)
print(sara)                    # Sara (22)
```

- **Fields are listed at the top.** Those without a value are given when the object is created, in order, parents first. There is no `__init__` to write.
- **A starting value is fresh for every object**, so two students never share one `grades` list by accident.
- **Methods use fields by name.** There is no `self`. A method's own variables cannot have the same name as a field.
- **`class Student(Person)`** builds on another class. A class without a parent builds on `Object`.
- **`text`** decides how an object looks when printed. Every object has it, and a class can replace it. Without that, `sara` would be shown as `Student(name: "Sara", age: 22, grades: [90])`.
- **Two objects are equal** when they have the same class and their fields are equal.

## Doing things together

Each line directly inside `together` runs at the same time as the others. The program continues when all of them are done.

```python
together:
    tea = make_tea()           # takes 3 seconds
    toast = make_toast()       # takes 2 seconds

print("Ready: {tea} and {toast}")     # after 3 seconds, not 5
```

There is one rule: **no line may change something that another line uses.** The compiler checks it, including inside the functions the lines call, so there is nothing to lock and nothing to remember.

```python
together:
    total = total + 10
    total = total + 20         # error: both lines change 'total'
```

- **The results are the same every time**, no matter which line is faster. Only the order of printed lines can differ.
- **The keyboard counts as something shared**, so only one line may ask for input.
- **Sometimes the compiler cannot be sure** that two lines are independent. Then it refuses, and says what made it unsure.
- **`return`, `break` and `continue` cannot jump out** of a `together` block.
- **Lines take turns when one of them pauses.** While a line calculates or asks for input, the others wait.

## Built-in functions

| Function | Does |
| --- | --- |
| `print(a, b, ...)` | shows the values on one line, separated by spaces |
| `input(text)` | shows the text and returns what was typed, as `Text` |
| `input_number(text)` | the same, but returns a `Number` and asks again if it was not one |
| `len(x)` | how many items are in a list or dictionary, or letters in a text |
| `sum(list)` | adds up a list of numbers |
| `pause(seconds)` | waits |
| `Number(x)`, `Text(x)` | turns a value into that kind. `Number("42")` is a `Whole`, `Number("4.2")` a `Decimal` |

Built-in names cannot be used for your own variables, functions or classes.

## Mistakes while running

Most mistakes are found before the program starts, but some depend on what happens later: dividing by zero, a list position or dictionary key that does not exist, text that is not a number, and a whole number that grows too large. The program then stops, shows the line, and explains what went wrong.

## Not in version 1

Splitting a program over several files, `None`, functions as values, default and named arguments, list comprehensions, catching errors, and reusing memory before the program ends.
