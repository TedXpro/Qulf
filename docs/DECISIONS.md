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
| 22 | The lexer continues after a mistake | Several mistakes can be fixed at once. Mistakes that only follow from another one are left out. |

## Things learned from testing

**MARS and Amharic.** MARS 4.5 accepts Amharic names for data, but `.asciiz "ቁልፍ"` prints as `AM`, because it keeps only the low byte of each character. Writing the text as UTF-8 with `.byte`, and starting Java with `-Dstdout.encoding=ISO-8859-1`, prints it correctly. The code generator will therefore write text as bytes.
