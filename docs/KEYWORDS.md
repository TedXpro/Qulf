# Words of the language

Every reserved word has an English and an Amharic spelling, and both mean exactly the same thing. A program can use either language, or mix them.

The Amharic column is a **first draft**. Words marked with ◆ are the ones most in need of a decision.

## Keywords

| English | Amharic | Literal meaning | Used for |
| --- | --- | --- | --- |
| `fn` | `ተግባር` | function, action | defining a function |
| `class` | `ክፍል` | class, section | defining your own kind of object |
| `together` | `አብሮ` | together | doing several things at the same time |
| `if` | `ከሆነ` | if it is | a condition ◆ |
| `elif` | `ወይምከሆነ` | or if it is | another condition ◆ |
| `else` | `አለበለዚያ` | otherwise | when no condition was true |
| `while` | `እስከሆነ` | as long as it is | repeating while a condition is true ◆ |
| `for` | `ለእያንዳንዱ` | for each | going through a range, list or dictionary |
| `in` | `ውስጥ` | inside | part of `for`, and checking what a list contains ◆ |
| `to` | `እስከ` | up to | the end of a range |
| `repeat` | `ድገም` | repeat! | repeating a number of times |
| `times` | `ጊዜ` | times | part of `repeat` |
| `return` | `መልስ` | answer, return | giving a result back |
| `break` | `አቋርጥ` | cut short! | leaving a loop |
| `continue` | `ቀጥል` | continue! | going to the next round of a loop |
| `pass` | `እለፍ` | pass! | doing nothing |
| `and` | `እና` | and | both are true |
| `or` | `ወይም` | or | at least one is true |
| `not` | `አይደለም` | it is not | the opposite ◆ |
| `is` | `ነው` | is | comparing, and checking a kind ◆ |
| `true` | `እውነት` | truth | the true value |
| `false` | `ሐሰት` | falsehood | the false value |

## Kinds of values

| English | Amharic | Literal meaning | Used for |
| --- | --- | --- | --- |
| `Object` | `ነገር` | thing | every value |
| `Number` | `ቁጥር` | number | whole and decimal numbers |
| `Whole` | `ሙሉቁጥር` | whole number | numbers without a fraction |
| `Decimal` | `አስርዮሽ` | decimal | numbers with a fraction |
| `Text` | `ጽሑፍ` | writing, text | text |
| `Bool` | `ቡል` | (transliteration) | true or false ◆ |
| `List` | `ዝርዝር` | list | several values in order |
| `Dictionary` | `መዝገብ` | register, record book | values looked up by a key |

## Built-in functions

| English | Amharic | Literal meaning | Used for |
| --- | --- | --- | --- |
| `print` | `አትም` | print! | showing values |
| `input` | `ጠይቅ` | ask! | asking for text |
| `input_number` | `ቁጥር_ጠይቅ` | ask for a number! | asking for a number |
| `len` | `ርዝመት` | length | how many items or letters |
| `sum` | `ድምር` | sum | adding up a list |
| `pause` | `ቆይ` | hold on! | waiting some seconds |

## Built-in methods

| English | Amharic | Literal meaning | Used for |
| --- | --- | --- | --- |
| `add` | `ጨምር` | add! | adding to a list |
| `remove` | `አስወግድ` | remove! | removing from a list or dictionary |
| `get` | `አግኝ` | find! | looking up a key that may be missing |
| `text` | `እንደጽሑፍ` | as text | how an object looks when printed |

## Word order ◆

Some of these words come naturally in Amharic: `1 እስከ 10` and `ድገም 3 ጊዜ` read as they should. Others normally come **after** the thing they describe, but Qulf has one grammar for both languages, and it puts them **before**:

| Qulf | Natural Amharic order |
| --- | --- |
| `ከሆነ ሀ > 5:` | ሀ > 5 ከሆነ |
| `ለእያንዳንዱ ሀ ውስጥ ቁጥሮች:` | ለእያንዳንዱ ሀ ቁጥሮች ውስጥ |
| `ሀ ነው አይደለም 4` | ሀ 4 አይደለም |

The project keeps one word order for both languages, so the parser stays simple and the two can be mixed freely. If a word reads badly at the front, the word can change; the order does not.

## Spelling variants

Amharic has several letters for the same sound, so ጽሑፍ and ፅሁፍ are the same word. Qulf accepts either spelling **for the words on this page**.

It does not do this for names chosen by the programmer: a variable called `ሥራዎች` and one called `ስራዎች` are different variables.
