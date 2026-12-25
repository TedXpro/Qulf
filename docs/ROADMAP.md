# Roadmap

Every step ends with something that runs and is tested. Before each one there are a few decisions to make about how the language should behave.

| Step | What gets built | Decisions to make first | Done when | Status |
| --- | --- | --- | --- | --- |
| 0. Foundation | Structure, language description, words in both languages | The ten choices in [Decisions](DECISIONS.md) | Tests run, documents agree with the code | **Done** |
| 1. Lexer | Source text to tokens, indentation, `{ }` inside text, first messages | How a message looks | `qulf tokens file.qulf` gives the same kinds of tokens, in the same order, for both versions of every example | **Done** |
| 2. Parser | Tokens to a syntax tree | Stop at the first mistake or report several | `qulf tree file.qulf` prints the tree of every example | **Done** |
| 3. Meaning | What every value is, on every line | How strict the warnings are, how much a message teaches | `mistake_text.qulf` is explained, and the correct examples are accepted | **Done** |
| 4. Steps | Tree to IR, first optimizations | Which optimizations are worth having | `qulf ir file.qulf` prints the steps | **Done** |
| 5. Assembly | Numbers, text, lists and functions in MIPS32, and a simulator to run it | How registers are given out | **`even_sum.qulf` runs in the simulator and in MARS, with the same output** | **Done** |
| 6. Objects | Classes, dictionaries and mixed lists | How equal objects are compared | **`students.qulf` and `shopping.qulf` run** | **Done** |
| 7. Together | A small scheduler, and the check that lines do not disturb each other | When to switch between lines | **`breakfast.qulf` takes 3 seconds, and `mistake_together.qulf` is explained** | **Done** |
| 8. Playground | The compiler in a web page, showing every phase | What it looks like, and how it fits the portfolio site | [A visitor can edit a program and watch it compile](https://yohannes-woldeyes.vercel.app/work/qulf/) | **Done** |
| 9. Release | README with a demo, license, published repository | License; what to write about it | It is public | |

Step 3 was the hardest and the most important, because it is what makes Qulf better than a copy of Python. Step 5 was the first moment a Qulf program really ran.
