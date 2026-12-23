# Grammar

`{ x }` means zero or more, `[ x ]` means optional, `|` means or. Words in quotes are tokens, written here in English; the Amharic spellings produce the same tokens. Names in capitals are tokens with a value or a special role.

## Tokens

| Token | Pattern |
| --- | --- |
| `NAME` | a letter or `_`, then letters, digits or `_`, and not a [keyword](KEYWORDS.md) |
| `WHOLE` | one or more digits `0` to `9` |
| `DECIMAL` | digits, a dot, digits |
| `TEXT` | everything between `"` and `"` on one line, split into plain pieces and `{ }` pieces |
| `NEWLINE` | the end of a line that contains at least one other token |
| `INDENT` | a line starts further to the right than the one before |
| `DEDENT` | a line returns to an earlier level; one token per level closed |
| `EOF` | the end of the file |

Blank lines and comments produce no tokens. Inside `( )`, `[ ]` and `{ }`, line ends and indentation are ignored, so long lists can be split over several lines. A line that begins with a keyword such as `for` or `return` cannot be inside brackets, so there the lexer reports the open bracket and starts a new statement.

## Program

```ebnf
program        = { function | class | statement } EOF ;

function       = "fn" NAME "(" [ NAME { "," NAME } ] ")" ":" block ;

class          = "class" NAME [ "(" NAME ")" ] ":"
                 NEWLINE INDENT member { member } DEDENT ;
member         = NAME [ "=" expression ] NEWLINE
               | function
               | "pass" NEWLINE ;
```

## Statements

```ebnf
block          = NEWLINE INDENT statement { statement } DEDENT ;
statement      = simple NEWLINE | if | while | for | repeat | together ;

simple         = expression [ ( "=" | "+=" | "-=" | "*=" | "/=" ) expression ]
               | "return" [ expression ]
               | "break" | "continue" | "pass" ;

if             = "if" expression ":" block
                 { "elif" expression ":" block }
                 [ "else" ":" block ] ;
while          = "while" expression ":" block ;
for            = "for" NAME [ "," NAME ] "in" expression [ "to" expression ] ":" block ;
repeat         = "repeat" expression "times" ":" block ;
together       = "together" ":" block ;
```

## Expressions

Each level binds tighter than the one above it.

```ebnf
expression     = and_test { "or" and_test } ;
and_test       = not_test { "and" not_test } ;
not_test       = "not" not_test | comparison ;
comparison     = sum [ compare sum ] ;
compare        = "==" | "!=" | "<" | "<=" | ">" | ">="
               | "is" [ "not" ] | "in" | "not" "in" ;
sum            = product { ( "+" | "-" ) product } ;
product        = unary { ( "*" | "/" | "//" | "%" ) unary } ;
unary          = "-" unary | postfix ;
postfix        = primary { "(" [ items ] ")" | "[" expression "]" | "." NAME } ;
primary        = WHOLE | DECIMAL | TEXT | "true" | "false" | NAME
               | "(" expression ")"
               | "[" [ items ] "]"
               | "{" [ entries ] "}" ;
items          = expression { "," expression } [ "," ] ;
entries        = entry { "," entry } [ "," ] ;
entry          = expression ":" expression ;
```

Each `{ }` piece inside a `TEXT` token is parsed as one `expression`.

## Notes

**One token is enough.** At every point the parser can choose what to do by looking only at the next token. That makes a hand-written recursive descent parser straightforward.

**Assignments are parsed as expressions first.** `total = 5` and `print(total)` both begin with a name, so the parser cannot tell them apart from the first token. It reads an expression, then looks for `=`. This accepts a little too much, such as `f(x) = 5`, so the parser then checks that the left side is a name, a list or dictionary element, or a field.

**The grammar does not know about kinds.** `thing is Number` and `thing is 7` look the same to the parser. The semantic phase sees that `Number` names a kind and treats it as a check.

**Indentation becomes brackets.** The grammar can be context-free because the lexer has already turned indentation into `INDENT` and `DEDENT`, which act like an opening and a closing bracket.

**The largest negative number needs care.** `-2147483648` is read as `-` applied to `2147483648`, which is too large for a `Whole` by itself. The compiler accepts that number only directly after a `-`.
