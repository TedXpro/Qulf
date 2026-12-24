# runtime

MIPS32 assembly that is added to compiled programs: objects, text, lists, dictionaries, and the scheduler behind `together`. People who write Qulf never see it. It provides everything the language has and the processor does not.

| File | Contains |
| --- | --- |
| [`memory.asm`](memory.asm) | room for new objects |
| [`numbers.asm`](numbers.asm) | calculating with numbers whose kind is only known while running |
| [`decimals.asm`](decimals.asm) | turning decimals into text |
| [`show.asm`](show.asm) | turning any value into text, or showing it |
| [`text.asm`](text.asm) | joining, comparing and searching text |
| [`lists.asm`](lists.asm) | lists |
| [`dictionaries.asm`](dictionaries.asm) | dictionaries |
| [`input.asm`](input.asm) | reading from the keyboard |
| [`together.asm`](together.asm) | several lines at the same time |
| [`failures.asm`](failures.asm) | stopping with an explanation |
| [`load.ts`](load.ts) | reads all of these |

Every part begins with `.globl` and its name, after a comment that says what it does and which registers it uses. [`link.ts`](../codegen/link.ts) uses that to add only the parts that a program needs.

## What values look like in memory

Every object begins with a word that says what it is. Each box below is 4 bytes, except for the bytes of text and the value of a decimal, which takes 8.

| Kind | Words |
| --- | --- |
| `Whole` | `1`, value |
| `Decimal` | `2`, unused, value |
| `Text` | `3`, letters, bytes, then the text as UTF-8 |
| `Bool` | `4`, 0 or 1. There are only two of them |
| `List` | `5`, length, room, address of the items |
| `Dictionary` | `6`, keys, entries, room, address of the entries, address of the table |
| Your classes | address of the class, then the fields |

**A list** that is full moves its items to a place with twice the room. So adding is fast however long it gets.

**A dictionary** keeps its entries in the order in which they were added. Its hash table only holds their positions. Finding a key takes about the same time for ten keys as for ten thousand.

**A class** has its name, its parent, its fields and its `text` method in memory, so that any object can be printed and compared.

## How `together` works

Each line becomes a function with its own stack, called a strand. A strand runs until it pauses or ends. Then the scheduler saves its registers, and continues the next strand that is ready. If none is ready, it sleeps until the first one is.

**Theory:** memory layout, dynamic dispatch, hash tables, context switching, cooperative scheduling.
