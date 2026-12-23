# Qulf ቁልፍ

**A programming language as easy to write as Python, that finds your mistakes before the program runs. Write it in English or Amharic.**

> **Status: in development.** The first phase of the compiler, the lexer, works. Programs cannot run yet; see the [roadmap](docs/ROADMAP.md).

```python
class Student:
    name
    grades = []

    fn average():
        return sum(grades) / len(grades)

sara = Student("Sara")
sara.grades.add(90)
sara.grades.add(85.5)

print("{sara.name} has an average of {sara.average()}")
```

## What makes it different

### It explains mistakes before they happen

This program would run in Python, and crash on its last line:

```python
total = 0
for age in ages:
    total += age
print("Total: " + total)
```

Qulf is designed to tell you before it starts, without you ever writing down a type:

```text
mistake_text.qulf, line 7

    print("Total: " + total)
          ^^^^^^^^^   ^^^^^
          Text        Whole

You are joining text and a number.
Try: print("Total: {total}")
```

### It does things together, safely

```python
together:
    tea = make_tea()           # takes 3 seconds
    toast = make_toast()       # takes 2 seconds

print("Ready: {tea} and {toast}")     # after 3 seconds, not 5
```

There is nothing to lock and nothing to wait for. If two lines would disturb each other, the compiler says so. *Qulf* (ቁልፍ) is Amharic for *lock*: the safety is built in, so you never have to write one.

### It speaks two languages

These are the same program:

```python
for i in 1 to 3:                    ለእያንዳንዱ ተራ ውስጥ 1 እስከ 3:
    print("Round {i}")                  አትም("ዙር {ተራ}")
```

More programs are in [`examples/`](examples/).

## Documentation

| Read this | To learn |
| --- | --- |
| [Language](docs/LANGUAGE.md) | everything you can write |
| [How it works](docs/HOW_IT_WORKS.md) | what each phase of the compiler does, following one line of code all the way to assembly |
| [Keywords](docs/KEYWORDS.md) | every word in English and Amharic |
| [Grammar](docs/GRAMMAR.md) | the formal grammar |
| [Decisions](docs/DECISIONS.md) | why the language is the way it is |
| [Roadmap](docs/ROADMAP.md) | what is built and what comes next |

## Project structure

```text
src/
  language/      the words of the language, in English and Amharic
  diagnostics/   messages that explain mistakes
  lexer/         phase 1: characters  ->  tokens
  parser/        phase 2: tokens      ->  syntax tree
  semantics/     phase 3: works out what every value is, and finds mistakes
  ir/            phase 4: syntax tree ->  simple steps, then optimization
  codegen/       phase 5: simple steps -> MIPS32 assembly
  runtime/       assembly added to every program: objects, text, lists, together
  simulator/     runs the assembly
  cli/           the `qulf` command
tests/           mirrors src/
examples/        the same programs in English (en/) and Amharic (am/)
playground/      the compiler running in a web page
docs/            the documents listed above
```

## Development

Requires Node 22.7 or newer.

```sh
npm install
npm test
npm run typecheck
```

To see what the lexer makes of a program:

```sh
npm run -s qulf tokens examples/en/hello.qulf
```
