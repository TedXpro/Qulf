# Decisions

What was chosen, what else was considered, and why.

## Chosen with the options side by side

| # | Question | Choice | Alternatives | Why, and what it costs |
| --- | --- | --- | --- | --- |
| 1 | What should Qulf be? | As easy as Python, but it finds mistakes first | A language about locks and tasks, which was the first design | Easy to write matters most. The compiler has to work out by itself what people do not write down. |
| 2 | How does it read? | Python's shape with plainer words | Almost exactly Python; close to plain sentences | Python users can read it at once. `1 to 10`, `repeat 3 times` and `"Hello {name}"` remove common stumbling blocks. |
| 3 | How do things run at the same time? | One word, `together` | Leaving it out; `critical` blocks and semaphores | No locks to understand. The compiler must prove that lines do not disturb each other, and refuses when it cannot. |
| 4 | What kinds of values are there? | Numbers with decimals, text, lists, dictionaries and classes, all of them an `Object` | A smaller set | Lists can mix kinds, as in Python. Mixed values carry a label at run time, which is slower than plain numbers. |
| 5 | How are blocks written? | Indentation | Braces; words with `end` | Clean to read. The lexer needs a stack, because a finite automaton cannot track indentation. |
| 6 | How are variables created? | Just `=` | A `let` keyword | Shorter. A misspelled name creates a new variable, so the compiler warns about variables that are never used. |
| 7 | Which human language? | English and Amharic, equal | Amharic only; Amharic added later | Readable by everyone, with an identity of its own. Every reserved word needs two spellings. |
| 8 | What is it called? | Qulf ቁልፍ | Tera ተራ; Sema ሰማ | Amharic for *lock*. A search found no other language using it. |
| 9 | What is the compiler written in? | TypeScript | Python; C++ | The same code runs in the terminal and in a web page, with no server. |
| 10 | What does it produce? | MIPS32 assembly | Own bytecode; WebAssembly; x86-64 | A real, readable instruction set, invisible to people who write Qulf. Text, lists and dictionaries do not exist there, so the project has to provide them. |

## Defaults that follow from those

These were filled in while writing the [language description](LANGUAGE.md). Each can still change.

| # | Default | Why |
| --- | --- | --- |
| 11 | A variable may change kind | Python programs do this often, as in `age = Number(age)`. The compiler follows the change. |
| 12 | Methods use fields by name, without `self` | Less to write. A method's own variables cannot share a name with a field. |
| 13 | Fields without a value are given when creating an object | It replaces `__init__` for ordinary classes. |
| 14 | A starting value such as `[]` is fresh for each object | Sharing it by accident is a well-known Python trap. |
| 15 | `1 to 10` includes 10 | It means what it says. |
| 16 | `is` compares values | In Python, `is` asks something subtly different and often surprises people. |
| 17 | There is no `None` in version 1 | Forgetting to check for it is one of the most common causes of crashes in Python. |
| 18 | A whole number that grows too large stops the program | A clear failure is better than a silently wrong number. |
| 19 | Memory is not reused in version 1 | Automatic clean-up is a project of its own. Long-running programs may run out of memory until it exists. |
| 20 | Text uses double quotes only | One way to write it. Single quotes are recognised and explained. |
| 21 | Messages use the language most of the program is written in | Nothing to configure. |
| 22 | The lexer and the parser continue after a mistake | Several mistakes can be fixed at once. Mistakes that only follow from another one are left out. |
| 23 | A condition must be `true` or `false` | In Python, `if x:` also works for numbers, text and lists, and it is easy to forget what counts as true. |
| 24 | Decimals are shown with at most 15 digits, and always with a point | `0.1 + 0.2` shows `0.3`, as people expect, and `2.0` shows that it is a `Decimal`. |
| 25 | `Whole` and `Decimal` can be mixed | The result is a `Whole` only if both are. `//` always gives a `Whole`, because it counts how often something fits. |
| 26 | `%` has the sign of the number after it | As in Python: `-1 % 7` is `6`, which is what is needed for days of the week and positions in a circle. |
| 27 | Dictionary keys are text, numbers or bools, and keep their order | A list could change while it is a key. `2` and `2.0` are equal, so they are the same key. |
| 28 | The lines of `together` take turns only when one of them pauses | The same program always does the same. Two lines that only calculate are not faster together. |
| 29 | Hints never stop a program | An unused variable is suspicious, but it can be part of a program that is being written. |
| 30 | A running program answers in the language it is written in | `true` is shown as `እውነት` in an Amharic program, and its mistakes are explained in Amharic. |
| 31 | A function that is used in more than 20 ways is checked for all further ones at once | Otherwise, a function that calls itself with a new kind every time could be checked forever. |

## Things learned from testing

**MARS and Amharic.** MARS 4.5 keeps only the low byte of each character in `.ascii "ቁልፍ"`, so it prints `AM`. The code generator therefore writes such text as UTF-8 with `.byte`, as numbers from -128 to 127, because MARS warns about larger ones. The program shows it with system call 15, which writes bytes to the screen without changing them.

**A mistake that hid itself.** After a mistake, the compiler treats the result as unknown and says nothing more about it. In `a[0] += 1`, with text in the list, that unknown result went back into the same list. The next time the compiler looked, it saw something unknown and stayed silent, and the program was accepted. Now an unknown part never excuses the known ones, and a program with anything unknown in it can no longer be accepted.

**Two places at one address.** The table of places had one row for the call before a division, and one for the division itself. Both had the same address when nothing was between them, and the wrong one was found. Comparing thousands of random programs with Python found it; no test written by hand had.
