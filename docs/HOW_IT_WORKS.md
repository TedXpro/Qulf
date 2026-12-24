# How the compiler works

A compiler is a pipeline. Each phase takes what the previous one produced, checks one kind of mistake, and hands on something closer to machine code.

```text
 source text
     |   1. lexical analysis       "are these valid words?"
  tokens
     |   2. syntax analysis        "do the words form valid sentences?"
 syntax tree
     |   3. semantic analysis      "do the sentences make sense?"
 checked tree
     |   4. IR and optimization    "what are the steps, and can there be fewer?"
 simple steps
     |   5. code generation        "how does the processor do each step?"
 MIPS32 assembly
```

None of this is visible to someone writing Qulf. They see their program run, or a message explaining what to fix.

This page follows one line through all of it, the one inside this loop:

```python
ages = [31, 24, 45]
total = 0
for age in ages:
    total = total + age
```

You can follow it yourself: save those lines, with `print(total)` after them, as `ages.qulf`. Each phase has a command that shows its result.

## 1. Lexical analysis: characters to tokens

The computer sees a row of characters. The **lexer** groups them into words, called **tokens**:

```text
NAME total    =    NAME total    +    NAME age    NEWLINE
```

**From automata theory.** Each kind of token is a *regular language*. A name is a letter followed by any number of letters, digits or underscores, and a finite automaton can recognise that by reading one character at a time.

**Where a finite automaton is not enough.** Qulf uses indentation for blocks. When a line moves back to the left, the lexer must know which earlier levels are still open, and there can be any number of them. A finite automaton has no memory for that. The lexer therefore keeps a **stack** of indentation levels, the same addition that turns a finite automaton into a pushdown automaton, and it produces two special tokens:

```text
for age in ages:              for NAME in NAME : NEWLINE
    total = total + age       INDENT  NAME = NAME + NAME NEWLINE
                              DEDENT
```

Text such as `"Total: {total}"` needs memory for the same reason: what is inside the braces is code, which can contain more text with more braces.

**Where Amharic comes in.** `for` and `ለእያንዳንዱ` both become the token `for`. No later phase needs to know that Qulf has two languages, apart from recognising the built-in names.

**Mistakes found here:** a character that is not part of the language, text with no closing quote, a bracket that is never closed, indentation that matches no earlier level.

**See it:** `qulf tokens ages.qulf`

## 2. Syntax analysis: tokens to a tree

The **parser** checks that the tokens follow the [grammar](GRAMMAR.md), and builds a tree that shows how they belong together:

```text
assign =
├── name total
└── +
    ├── name total
    └── name age
```

**From automata theory.** The grammar is *context-free*. Expressions can contain expressions, to any depth, which no regular language can describe.

**How it is done.** Qulf uses *recursive descent*: one function per grammar rule, each calling the others. The grammar is designed so that the parser always knows what to do by looking at just the next token.

**After a mistake**, the parser moves to the next statement and continues, so several mistakes can be fixed at once.

**Mistakes found here:** a missing `:`, a closing bracket too many, `x = = 5`.

**See it:** `qulf tree ages.qulf`

## 3. Semantic analysis: does it make sense?

`total = total + "hello"` is grammatically perfect and still cannot work. This phase walks the tree and answers three questions.

| Question | Answer for our line |
| --- | --- |
| What does each name refer to? | `total` was created on line 2, and `age` by the loop |
| What can each one hold here? | `ages` holds only whole numbers, so `age` is `Whole`; `total` starts as `Whole`, and `Whole + Whole` is `Whole` |
| Can this operation work for all of that? | yes |

**From automata theory.** "Every name must have a value before it is used" cannot be expressed by a context-free grammar. That is why this is a separate phase with its own memory, the **symbol table**.

**This is the heart of Qulf.** Nobody writes down what kind of value a variable holds, so the compiler works it out. It starts from what is certain, such as `0` being a `Whole`, and carries that knowledge through every line, loop and function call until nothing new is learned. This technique is called *data-flow analysis*.

The same knowledge makes a mixed list such as `[7, "coffee"]` safe: the compiler knows an item may be a `Whole` or a `Text`, and only complains about an operation that would fail for one of them. It also decides whether the lines of a `together` block are independent, by collecting what each line reads and changes.

**A function is checked once for each way it is used.** With `add(1, 2)` and `add("a", "b")`, the compiler looks at `add` twice: once for whole numbers and once for text. That is why nobody has to say what `a` and `b` are, and why each version can be fast.

**A mistake is reported once.** After a mistake, the compiler does not know what the value is, so it says nothing more about it. But it still checks everything it does know: a mistake must never hide another one.

**Mistakes found here:** names without a value, joining text and a number, calling a method that does not exist, two lines of `together` that disturb each other.

**See it:** `qulf check ages.qulf`

## 4. IR and optimization: a list of simple steps

A tree is convenient for checking, but a processor runs a list. The tree is flattened into an **intermediate representation (IR)** in which every step does one thing. This is the whole loop:

```text
    list = t1
    index = 0
  for:
    t2 = memory[list + 4]
    t3 = index < t2
    if t3 go to body, else after
  body:
    t4 = item index of list
    age = whole from object t4
    total = total + age
    index = index + 1
    go to for
  after:
```

The length of a list is kept 4 bytes after its start, which is what `memory[list + 4]` reads.

The IR belongs to neither Qulf nor MIPS, which makes it the right place for improvements that apply everywhere:

| Improvement | Example |
| --- | --- |
| Calculate what is already known | `x = 2 * 60` becomes `x = 120` |
| Do the same calculation only once | in `(a * b) + (a * b)`, `a * b` |
| Remove what is never used, or never reached | the inside of `if 1 > 2:` |
| Remove copies | `t = item`, `age = t` becomes `age = item` |

A calculation that would fail, such as `1 // 0`, is left alone. The running program has to explain it.

**See it:** `qulf ir ages.qulf`

## 5. Code generation: MIPS32 assembly

Each step becomes real instructions, and the values are given registers. Because phase 3 proved that both sides are whole numbers, our line becomes a single instruction:

```asm
    # 4: total = total + age
    add $t1, $t1, $t0
```

**Giving out registers.** There are more values than registers. Two values can share one if they are never needed at the same time, so the compiler draws a graph: a dot for every value, and a line between two dots that are needed at the same time. Giving out registers is then *colouring the graph*, so that connected dots get different colours. Values for which there is no colour left stay in memory.

**This is where working out the kinds pays off a second time.** Python has to look up what `total` and `age` are every time it runs that line. Qulf already knows. Only when a value really can be of several kinds, such as an item from a mixed list, does it carry a small label saying what it is, which the program checks as it runs.

**Checks that cost nothing.** `add` is also the check that the result is not too large. If it is, the processor itself stops the program and jumps to a fixed place. The runtime there looks up the address of the `add` in a table that the compiler made, and finds the line of the program and the message to show.

**See it:** `qulf asm ages.qulf`

## The runtime

MIPS knows about numbers and memory, but not about text, lists, dictionaries or objects, and it cannot do two things at once. Every compiled program therefore includes ready-made assembly routines from the **[runtime](../src/runtime/README.md)**. Only those it needs: `print("Hello")` gets a single one.

- **Objects.** Every value that is not kept as a plain number is a block of memory that begins with its kind. That shared beginning is what makes everything an `Object`.
- **Text, lists and dictionaries.** Joining, growing, looking up and printing.
- **`together`.** A small scheduler gives each line its own stack. When one line waits, another one works. When all of them wait, the program sleeps until the first is ready.

## Running it

The [simulator](../src/simulator/README.md) is a small MIPS32 computer written in TypeScript. It has registers and memory, and repeats the same three steps until the program ends: *fetch* the next instruction, *decode* what it says, and *execute* it. The same assembly also runs in [MARS](https://dpetersanderson.github.io/), a simulator used in teaching:

```sh
qulf asm ages.qulf ages.asm
java -jar Mars4_5.jar nc ages.asm
```
