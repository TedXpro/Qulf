import { BUILTINS, KEYWORDS, METHODS, type Language } from "../language/vocabulary.ts";

/** What is wrong, in plain words, and what to do about it. */
export interface Wording {
  readonly problem: string;
  readonly help: string;
}

export type Message = Readonly<Record<Language, Wording>>;

/** Something that is called differently in each language, such as a kind of value. */
export type Localized = Readonly<Record<Language, string>>;

/** The spelling of a reserved word in Amharic. Anything else stays as it is. */
function inAmharic(word: string): string {
  return ({ ...KEYWORDS, ...BUILTINS, ...METHODS } as Record<string, string>)[word] ?? word;
}

/** Every message the compiler can give, in both languages. */
export const MESSAGES = {
  // Characters
  unknownCharacter: (character: string): Message => ({
    en: { problem: `Qulf does not use the character ${character}`, help: "Remove it, or put it inside text." },
    am: { problem: `ቁልፍ ${character} የሚለውን ምልክት አይጠቀምም።`, help: "ያስወግዱት፣ ወይም በጽሑፍ ውስጥ ያስገቡት።" },
  }),
  useInstead: (found: string, replacement: string): Message => ({
    en: { problem: `Qulf does not use ${found}`, help: `Write ${replacement} instead.` },
    am: { problem: `ቁልፍ ${found} የሚለውን አይጠቀምም።`, help: `በምትኩ ${inAmharic(replacement)} ብለው ይጻፉ።` },
  }),
  oneStatementPerLine: (found: string): Message => ({
    en: { problem: `Qulf does not use ${found}`, help: "Start a new line instead." },
    am: { problem: `ቁልፍ ${found} የሚለውን አይጠቀምም።`, help: "በምትኩ አዲስ መስመር ይጀምሩ።" },
  }),

  // Numbers and names
  ethiopicNumber: (): Message => ({
    en: { problem: "Qulf cannot read this number.", help: "Write numbers with the digits 0 to 9." },
    am: { problem: "ቁልፍ ይህን ቁጥር ማንበብ አይችልም።", help: "ቁጥሮችን ከ0 እስከ 9 ባሉ አሃዞች ይጻፉ።" },
  }),
  wholeTooLarge: (digits: string): Message => ({
    en: {
      problem: "This whole number is too large.",
      help: `The largest is 2147483647. A decimal can be larger: ${digits}.0`,
    },
    am: {
      problem: "ይህ ሙሉ ቁጥር በጣም ትልቅ ነው።",
      help: `ትልቁ 2147483647 ነው። አስርዮሽ ከዚያ ሊበልጥ ይችላል: ${digits}.0`,
    },
  }),
  tooManyPoints: (): Message => ({
    en: { problem: "A number can have only one decimal point.", help: "Remove the extra ones." },
    am: { problem: "አንድ ቁጥር አንድ የአስርዮሽ ነጥብ ብቻ ሊኖረው ይችላል።", help: "ትርፍ ነጥቦቹን ያስወግዱ።" },
  }),
  missingZero: (written: string): Message => ({
    en: { problem: "A decimal needs a digit before the point.", help: `Try: 0${written}` },
    am: { problem: "አስርዮሽ ቁጥር ከነጥቡ በፊት አሃዝ ያስፈልገዋል።", help: `ይሞክሩ: 0${written}` },
  }),
  missingSpace: (number: string, word: string): Message => ({
    en: { problem: "There is a space missing here.", help: `Try: ${number} ${word}` },
    am: { problem: "እዚህ ክፍተት ይጎድላል።", help: `ይሞክሩ: ${number} ${word}` },
  }),
  nameStartsWithDigit: (): Message => ({
    en: { problem: "A name cannot start with a digit.", help: "Start it with a letter." },
    am: { problem: "ስም በአሃዝ መጀመር አይችልም።", help: "በፊደል ይጀምሩት።" },
  }),

  // Text
  wrongQuotes: (): Message => ({
    en: { problem: "Text goes between straight double quotes.", help: 'Use " at both ends.' },
    am: { problem: 'ጽሑፍ በ" እና በ" መካከል ይጻፋል።', help: 'በሁለቱም ጫፎች " ይጠቀሙ።' },
  }),
  unclosedText: (): Message => ({
    en: { problem: "This text has no closing quote.", help: 'Add " where the text ends.' },
    am: { problem: "ይህ ጽሑፍ መዝጊያ ጥቅስ የለውም።", help: 'ጽሑፉ የሚያልቅበት ቦታ ላይ " ይጨምሩ።' },
  }),
  unknownEscape: (written: string): Message => ({
    en: { problem: `${written} has no meaning inside text.`, help: "For a real backslash, write \\\\" },
    am: { problem: `${written} በጽሑፍ ውስጥ ትርጉም የለውም።`, help: "ለእውነተኛ \\ ምልክት \\\\ ብለው ይጻፉ።" },
  }),
  unclosedBrace: (): Message => ({
    en: { problem: "This { is never closed.", help: "Add } after the value, or write {{ for a real brace." },
    am: { problem: "ይህ { አልተዘጋም።", help: "ከዋጋው በኋላ } ይጨምሩ፣ ወይም ለእውነተኛ ቅንፍ {{ ብለው ይጻፉ።" },
  }),
  strayBrace: (): Message => ({
    en: { problem: "This } has no { before it.", help: "Add the missing {, or write }} for a real brace." },
    am: { problem: "ከዚህ } በፊት { የለም።", help: "የጎደለውን { ይጨምሩ፣ ወይም ለእውነተኛ ቅንፍ }} ብለው ይጻፉ።" },
  }),
  emptyBraces: (): Message => ({
    en: { problem: "There is nothing between these braces.", help: "Put a value inside, or write {{}} for real braces." },
    am: { problem: "በእነዚህ ቅንፎች መካከል ምንም የለም።", help: "ዋጋ ያስገቡ፣ ወይም ለእውነተኛ ቅንፎች {{}} ብለው ይጻፉ።" },
  }),

  // Lines and brackets
  unalignedLine: (): Message => ({
    en: {
      problem: "This line does not line up with any block above it.",
      help: "Start it exactly below the lines it belongs with.",
    },
    am: { problem: "ይህ መስመር ከላይ ካሉት መስመሮች ጋር አይስተካከልም።", help: "አብሮ ከሚሄድባቸው መስመሮች ትክክል ስር ይጀምሩት።" },
  }),
  mixedIndentation: (): Message => ({
    en: {
      problem: "Some lines start with tabs and others with spaces.",
      help: "Use the same one everywhere. Spaces are the usual choice.",
    },
    am: { problem: "አንዳንድ መስመሮች በታብ፣ ሌሎች በክፍተት ይጀምራሉ።", help: "በሁሉም ቦታ አንዱን ብቻ ይጠቀሙ። ክፍተት የተለመደ ነው።" },
  }),
  unclosedBracket: (open: string, close: string): Message => ({
    en: { problem: `This ${open} is never closed.`, help: `Add the missing ${close}` },
    am: { problem: `ይህ ${open} አልተዘጋም።`, help: `የጎደለውን ${close} ይጨምሩ።` },
  }),

  // ------------------------------------------------------------- grammar
  unexpected: (found: string): Message => ({
    en: { problem: `Qulf did not expect ${found} here.`, help: "Something may be missing before it, or it may be one too many." },
    am: { problem: `ቁልፍ ${found} እዚህ አልጠበቀም።`, help: "ከፊቱ የሆነ ነገር ጎድሎ ይሆናል፣ ወይም ትርፍ ሊሆን ይችላል።" },
  }),
  missingSymbol: (symbol: string): Message => ({
    en: { problem: `This line needs ${symbol} here.`, help: `Add ${symbol}` },
    am: { problem: `ይህ መስመር እዚህ ${inAmharic(symbol)} ያስፈልገዋል።`, help: `${inAmharic(symbol)} ይጨምሩ።` },
  }),
  missingColon: (): Message => ({
    en: { problem: "This line needs a : at the end.", help: "Add : to begin the block below it." },
    am: { problem: "ይህ መስመር መጨረሻው ላይ : ያስፈልገዋል።", help: "ከሥሩ ያለውን ክፍል ለመጀመር : ይጨምሩ።" },
  }),
  missingBlock: (): Message => ({
    en: { problem: "There is nothing inside this block.", help: "Start the next line further to the right, or write pass there." },
    am: { problem: "በዚህ ክፍል ውስጥ ምንም የለም።", help: "ቀጣዩን መስመር ወደ ቀኝ ገባ አድርገው ይጀምሩ፣ ወይም እለፍ ብለው ይጻፉ።" },
  }),
  blockOnSameLine: (): Message => ({
    en: { problem: "This belongs on a line of its own.", help: "Move it to the next line, further to the right." },
    am: { problem: "ይህ በራሱ መስመር ላይ መሆን አለበት።", help: "ወደ ቀጣዩ መስመር ያውርዱት፣ ወደ ቀኝ ገባ አድርገው።" },
  }),
  unexpectedIndent: (): Message => ({
    en: { problem: "This line starts further to the right than the one above it.", help: "Line it up, or check that the line above ends with :" },
    am: { problem: "ይህ መስመር ከላይኛው ይልቅ ወደ ቀኝ ገብቷል።", help: "ያስተካክሉት፣ ወይም የላይኛው መስመር በ: ማለቁን ያረጋግጡ።" },
  }),
  missingValue: (): Message => ({
    en: { problem: "A value is missing here.", help: "Write a number, some text, a name or a calculation." },
    am: { problem: "እዚህ ዋጋ ይጎድላል።", help: "ቁጥር፣ ጽሑፍ፣ ስም ወይም ስሌት ይጻፉ።" },
  }),
  missingName: (found: string): Message => ({
    en: { problem: found === "" ? "A name is missing here." : `A name is needed here, not ${found}`, help: "A name starts with a letter." },
    am: { problem: found === "" ? "እዚህ ስም ይጎድላል።" : `እዚህ ስም እንጂ ${found} አይሆንም።`, help: "ስም በፊደል ይጀምራል።" },
  }),
  reservedWord: (word: string): Message => ({
    en: { problem: `${word} is a word of the language, so it cannot be used here.`, help: "Choose another name." },
    am: { problem: `${word} የቋንቋው ቃል ስለሆነ እዚህ መጠቀም አይቻልም።`, help: "ሌላ ስም ይምረጡ።" },
  }),
  cannotAssign: (): Message => ({
    en: { problem: "This cannot be given a value.", help: "Only a name, an item of a list or dictionary, or a field can." },
    am: { problem: "ለዚህ ዋጋ መስጠት አይቻልም።", help: "ለስም፣ ለዝርዝር ወይም ለመዝገብ አካል፣ ወይም ለክፍል መስክ ብቻ ይቻላል።" },
  }),
  useDoubleEquals: (): Message => ({
    en: { problem: "= gives a name a value, which cannot be done here.", help: "To compare two values, write ==" },
    am: { problem: "= ለስም ዋጋ ይሰጣል፤ እዚህ ግን አይቻልም።", help: "ሁለት ዋጋዎችን ለማነጻጸር == ብለው ይጻፉ።" },
  }),
  chainedComparison: (): Message => ({
    en: { problem: "Only two values can be compared at a time.", help: "Join two comparisons: a < b and b < c" },
    am: { problem: "በአንድ ጊዜ ሁለት ዋጋዎችን ብቻ ማነጻጸር ይቻላል።", help: "ሁለት ንጽጽሮችን ያገናኙ: a < b እና b < c" },
  }),
  withoutIf: (word: string): Message => ({
    en: { problem: `This ${word} does not follow an if.`, help: "Line it up with the if it belongs to." },
    am: { problem: `ይህ ${word} ከከሆነ በኋላ አልመጣም።`, help: "ከሚመለከተው ከሆነ ጋር ያስተካክሉት።" },
  }),
  definitionInside: (): Message => ({
    en: { problem: "Functions and classes cannot be defined inside a block.", help: "Move the definition to the left edge." },
    am: { problem: "ተግባር እና ክፍል በሌላ ነገር ውስጥ መግለጽ አይቻልም።", help: "ወደ ግራ ጠርዝ ያውጡት።" },
  }),
  missingBrackets: (name: string): Message => ({
    en: { problem: `${name} needs brackets around its values.`, help: `Write ${name}( ... )` },
    am: { problem: `${name} ዋጋዎቹን በቅንፍ ውስጥ ይፈልጋል።`, help: `${name}( ... ) ብለው ይጻፉ።` },
  }),
  textPrefix: (letter: string): Message => ({
    en: { problem: "Text needs no letter in front of it.", help: `Remove the ${letter}. Values between { and } always work.` },
    am: { problem: "ከጽሑፍ በፊት ፊደል አያስፈልግም።", help: `${letter} የሚለውን ያስወግዱ። በ{ እና } መካከል ያሉ ዋጋዎች ሁልጊዜ ይሠራሉ።` },
  }),
  noImport: (): Message => ({
    en: { problem: "Qulf programs are written in a single file.", help: "Remove this line." },
    am: { problem: "የቁልፍ ፕሮግራም በአንድ ፋይል ይጻፋል።", help: "ይህን መስመር ያስወግዱ።" },
  }),

  // --------------------------------------------------------------- names
  unknownName: (name: string): Message => ({
    en: { problem: `Nothing is called ${name}`, help: "Give it a value first, or check the spelling." },
    am: { problem: `${name} የሚባል ነገር የለም።`, help: "መጀመሪያ ዋጋ ይስጡት፣ ወይም አጻጻፉን ያረጋግጡ።" },
  }),
  similarName: (name: string, similar: string): Message => ({
    en: { problem: `Nothing is called ${name}`, help: `Did you mean ${similar}?` },
    am: { problem: `${name} የሚባል ነገር የለም።`, help: `${similar} ለማለት ነው?` },
  }),
  noNone: (): Message => ({
    en: { problem: "Qulf has no None.", help: "Use a value that fits, such as 0, an empty text or false." },
    am: { problem: "ቁልፍ None የለውም።", help: "ተስማሚ ዋጋ ይጠቀሙ፣ ለምሳሌ 0፣ ባዶ ጽሑፍ ወይም ሐሰት።" },
  }),
  noSelf: (): Message => ({
    en: { problem: "Qulf has no self.", help: "Inside a class, use fields and methods by their name alone." },
    am: { problem: "ቁልፍ self የለውም።", help: "በክፍል ውስጥ መስኮችን እና ተግባሮችን በስማቸው ብቻ ይጠቀሙ።" },
  }),
  nameTaken: (name: string): Message => ({
    en: { problem: `${name} already means something else in this program.`, help: "Choose another name." },
    am: { problem: `${name} በዚህ ፕሮግራም ውስጥ ሌላ ትርጉም አለው።`, help: "ሌላ ስም ይምረጡ።" },
  }),
  nameIsBuiltin: (name: string): Message => ({
    en: { problem: `${name} is built into Qulf, so it cannot be given another meaning.`, help: "Choose another name." },
    am: { problem: `${name} የቁልፍ አብሮ የተሠራ ስም ስለሆነ ሌላ ትርጉም ሊሰጠው አይችልም።`, help: "ሌላ ስም ይምረጡ።" },
  }),
  nameIsField: (name: string): Message => ({
    en: { problem: `${name} is a field of this class, so it cannot be used for something else here.`, help: "Choose another name." },
    am: { problem: `${name} የዚህ ክፍል መስክ ስለሆነ እዚህ ለሌላ ነገር መጠቀም አይቻልም።`, help: "ሌላ ስም ይምረጡ።" },
  }),
  notAClass: (name: string): Message => ({
    en: { problem: `${name} is not a class that can be built on.`, help: "Write the name of another class of this program." },
    am: { problem: `${name} ሊመሠረትበት የሚችል ክፍል አይደለም።`, help: "በዚህ ፕሮግራም ያለ ሌላ ክፍል ስም ይጻፉ።" },
  }),
  parentCycle: (name: string): Message => ({
    en: { problem: `${name} is built on itself.`, help: "Remove one of the classes between brackets." },
    am: { problem: `${name} በራሱ ላይ ተመሥርቷል።`, help: "በቅንፍ ውስጥ ካሉት ክፍሎች አንዱን ያስወግዱ።" },
  }),
  notAValue: (name: string): Message => ({
    en: { problem: `${name} is not a value by itself.`, help: `To use it, write ${name}( ... )` },
    am: { problem: `${name} በራሱ ዋጋ አይደለም።`, help: `ለመጠቀም ${name}( ... ) ብለው ይጻፉ።` },
  }),
  returnOutside: (): Message => ({
    en: { problem: "return can only be used inside a function.", help: "Remove it, or move it into a function." },
    am: { problem: "መልስ በተግባር ውስጥ ብቻ ይሠራል።", help: "ያስወግዱት፣ ወይም ወደ ተግባር ውስጥ ያስገቡት።" },
  }),
  jumpOutside: (word: string): Message => ({
    en: { problem: `${word} can only be used inside a loop.`, help: "Remove it, or move it into a loop." },
    am: { problem: `${inAmharic(word)} በድግግሞሽ ውስጥ ብቻ ይሠራል።`, help: "ያስወግዱት፣ ወይም ወደ ድግግሞሽ ውስጥ ያስገቡት።" },
  }),
  jumpOutOfTogether: (word: string): Message => ({
    en: { problem: `${word} cannot jump out of a together block.`, help: "Finish the block first, and do this after it." },
    am: { problem: `${inAmharic(word)} ከአብሮ ክፍል ዘሎ መውጣት አይችልም።`, help: "መጀመሪያ ክፍሉን ይጨርሱ፣ ከዚያ በኋላ ያድርጉት።" },
  }),

  // --------------------------------------------------------------- kinds
  noValueYet: (name: string): Message => ({
    en: { problem: `${name} might not have a value yet.`, help: "Give it a value before this line, on every path that leads here." },
    am: { problem: `${name} እስካሁን ዋጋ ላይኖረው ይችላል።`, help: "ከዚህ መስመር በፊት፣ ወደዚህ በሚያደርስ በእያንዳንዱ መንገድ ዋጋ ይስጡት።" },
  }),
  functionNeedsValue: (called: string, name: string): Message => ({
    en: { problem: `${called} uses ${name}, which might not have a value yet.`, help: `Give ${name} a value before this line.` },
    am: { problem: `${called} የሚጠቀመው ${name} እስካሁን ዋጋ ላይኖረው ይችላል።`, help: `ከዚህ መስመር በፊት ለ${name} ዋጋ ይስጡ።` },
  }),
  textAndNumber: (suggestion: string): Message => ({
    en: { problem: "You are joining text and a number.", help: suggestion === "" ? "Put the number inside the text, between { and }." : `Try: ${suggestion}` },
    am: { problem: "ጽሑፍ እና ቁጥር እያገናኙ ነው።", help: suggestion === "" ? "ቁጥሩን በጽሑፉ ውስጥ በ{ እና } መካከል ያስገቡ።" : `ይሞክሩ: ${suggestion}` },
  }),
  cannotCombine: (operator: string, left: Localized, right: Localized): Message => ({
    en: { problem: `${operator} does not work between ${left.en} and ${right.en}.`, help: "Turn one of them into the kind you need first, with Number( ) or Text( )." },
    am: { problem: `${operator} በ${left.am} እና በ${right.am} መካከል አይሠራም።`, help: "መጀመሪያ አንዱን በቁጥር( ) ወይም በጽሑፍ( ) ወደሚፈልጉት ዓይነት ይቀይሩ።" },
  }),
  wrongKind: (found: Localized, needed: Localized): Message => ({
    en: { problem: `This is ${found.en}, but ${needed.en} is needed here.`, help: "If it can be of several kinds, check it first with is." },
    am: { problem: `ይህ ${found.am} ነው፤ እዚህ ግን ${needed.am} ያስፈልጋል።`, help: "የተለያዩ ዓይነቶች ሊሆን የሚችል ከሆነ መጀመሪያ በነው ያረጋግጡ።" },
  }),
  notYesOrNo: (found: Localized): Message => ({
    en: { problem: `A condition must be true or false, but this is ${found.en}.`, help: "Compare it with something, such as x > 0 or x != \"\"" },
    am: { problem: `ሁኔታ እውነት ወይም ሐሰት መሆን አለበት፤ ይህ ግን ${found.am} ነው።`, help: "ከሌላ ነገር ጋር ያነጻጽሩት፣ ለምሳሌ x > 0 ወይም x != \"\"" },
  }),
  noResult: (name: string): Message => ({
    en: { problem: `${name} does not give back a value.`, help: `Use return in ${name}, or call it on a line of its own.` },
    am: { problem: `${name} ዋጋ አይመልስም።`, help: `በ${name} ውስጥ መልስ ይጠቀሙ፣ ወይም በራሱ መስመር ላይ ይጥሩት።` },
  }),
  notAlwaysResult: (name: string): Message => ({
    en: { problem: `${name} does not always give back a value.`, help: `Make sure every path through ${name} ends with a return.` },
    am: { problem: `${name} ሁልጊዜ ዋጋ አይመልስም።`, help: `በ${name} ውስጥ ያለ እያንዳንዱ መንገድ በመልስ ማለቁን ያረጋግጡ።` },
  }),
  cannotCall: (found: Localized): Message => ({
    en: { problem: `This is ${found.en}, so it cannot be called.`, help: "Only functions, methods and classes can be followed by ( )." },
    am: { problem: `ይህ ${found.am} ስለሆነ ሊጠራ አይችልም።`, help: "( ) ከተግባር እና ከክፍል በኋላ ብቻ ይመጣል።" },
  }),
  wrongCount: (name: string, needed: number, given: number): Message => ({
    en: { problem: `${name} needs ${needed} ${needed === 1 ? "value" : "values"}, but got ${given}.`, help: "Check the values between the brackets." },
    am: { problem: `${name} ${needed} ዋጋ ይፈልጋል፤ የተሰጠው ግን ${given} ነው።`, help: "በቅንፉ ውስጥ ያሉትን ዋጋዎች ያረጋግጡ።" },
  }),
  noMember: (kind: Localized, member: string): Message => ({
    en: { problem: `${kind.en} has nothing called ${member}`, help: "Check the spelling, or what kind of value this is." },
    am: { problem: `${kind.am} ${member} የሚባል ነገር የለውም።`, help: "አጻጻፉን፣ ወይም ይህ ምን ዓይነት ዋጋ እንደሆነ ያረጋግጡ።" },
  }),
  similarMember: (kind: Localized, member: string, similar: string): Message => ({
    en: { problem: `${kind.en} has nothing called ${member}`, help: `Did you mean ${similar}?` },
    am: { problem: `${kind.am} ${member} የሚባል ነገር የለውም።`, help: `${inAmharic(similar)} ለማለት ነው?` },
  }),
  memberIsMethod: (member: string): Message => ({
    en: { problem: `${member} is something this value can do, not a value itself.`, help: `Add brackets: ${member}()` },
    am: { problem: `${member} ይህ ዋጋ የሚሠራው ተግባር እንጂ ራሱ ዋጋ አይደለም።`, help: `ቅንፍ ይጨምሩ: ${member}()` },
  }),
  notADictionary: (found: Localized): Message => ({
    en: { problem: `Two names only work for a Dictionary, but this is ${found.en}.`, help: "Use one name." },
    am: { problem: `ሁለት ስሞች ለመዝገብ ብቻ ይሠራሉ፤ ይህ ግን ${found.am} ነው።`, help: "አንድ ስም ይጠቀሙ።" },
  }),
  textMustReturnText: (found: Localized): Message => ({
    en: { problem: `The method text must give back Text, but this gives back ${found.en}.`, help: "It decides how the object looks when printed." },
    am: { problem: `እንደጽሑፍ የሚለው ተግባር ጽሑፍ መመለስ አለበት፤ ይህ ግን ${found.am} ይመልሳል።`, help: "ነገሩ ሲታተም እንዴት እንደሚታይ ይወስናል።" },
  }),

  // ------------------------------------------------------------ together
  bothChange: (first: number, second: number, name: string): Message => ({
    en: { problem: `Lines ${first} and ${second} run at the same time, and both change ${name}.`, help: "Give each its own name, and combine them after the block." },
    am: { problem: `መስመር ${first} እና ${second} አብረው ይሠራሉ፤ ሁለቱም ${name} የሚለውን ይቀይራሉ።`, help: "ለእያንዳንዱ የራሱን ስም ይስጡ፣ ከክፍሉ በኋላም ያዋህዷቸው።" },
  }),
  oneChangesOther: (changing: number, using: number, name: string): Message => ({
    en: { problem: `Line ${changing} changes ${name} while line ${using} is using it.`, help: "Move one of them out of the together block." },
    am: { problem: `መስመር ${using} ${name} የሚለውን እየተጠቀመ ሳለ መስመር ${changing} ይቀይረዋል።`, help: "አንዱን ከአብሮ ክፍል ያውጡት።" },
  }),
  bothAsk: (first: number, second: number): Message => ({
    en: { problem: `Lines ${first} and ${second} run at the same time, and both ask for input.`, help: "Ask for one of them before the together block." },
    am: { problem: `መስመር ${first} እና ${second} አብረው ይሠራሉ፤ ሁለቱም ግብዓት ይጠይቃሉ።`, help: "አንዱን ከአብሮ ክፍል በፊት ይጠይቁ።" },
  }),
  maybeSameObject: (first: number, second: number, kind: Localized): Message => ({
    en: { problem: `Lines ${first} and ${second} run at the same time, and may change the same ${kind.en}.`, help: "Qulf cannot be sure that they do not. Move one of them out of the block." },
    am: { problem: `መስመር ${first} እና ${second} አብረው ይሠራሉ፤ አንድ ዓይነት ${kind.am} ሊቀይሩ ይችላሉ።`, help: "ቁልፍ እንደማይቀይሩ እርግጠኛ መሆን አይችልም። አንዱን ከክፍሉ ያውጡት።" },
  }),

  // ------------------------------------------------------------ warnings
  unusedVariable: (name: string): Message => ({
    en: { problem: `${name} is given a value, but never used.`, help: "Check the spelling, or remove it." },
    am: { problem: `${name} ዋጋ ተሰጥቶታል፣ ግን ጥቅም ላይ አልዋለም።`, help: "አጻጻፉን ያረጋግጡ፣ ወይም ያስወግዱት።" },
  }),
  unusedSimilar: (name: string, similar: string): Message => ({
    en: { problem: `${name} is given a value, but never used.`, help: `Did you mean ${similar}?` },
    am: { problem: `${name} ዋጋ ተሰጥቶታል፣ ግን ጥቅም ላይ አልዋለም።`, help: `${similar} ለማለት ነው?` },
  }),
  unusedValue: (): Message => ({
    en: { problem: "This value is worked out, but nothing is done with it.", help: "Print it, or give it a name." },
    am: { problem: "ይህ ዋጋ ይሰላል፣ ግን ምንም አይደረግበትም።", help: "ያትሙት፣ ወይም ስም ይስጡት።" },
  }),
  neverEqual: (left: Localized, right: Localized): Message => ({
    en: { problem: `${left.en} is never equal to ${right.en}.`, help: "Turn one of them into the kind of the other first." },
    am: { problem: `${left.am} ከ${right.am} ጋር መቼም እኩል አይሆንም።`, help: "መጀመሪያ አንዱን ወደ ሌላው ዓይነት ይቀይሩ።" },
  }),
  neverCalled: (name: string): Message => ({
    en: { problem: `${name} is never called, so Qulf could not check it completely.`, help: "Call it, or remove it." },
    am: { problem: `${name} አልተጠራም፤ ስለዚህ ቁልፍ ሙሉ በሙሉ ሊያረጋግጠው አልቻለም።`, help: "ይጥሩት፣ ወይም ያስወግዱት።" },
  }),

  // -------------------------------------------------------- while running
  divisionByZero: (): Message => ({
    en: { problem: "This divides by zero.", help: "Check that the number is not 0 first." },
    am: { problem: "ይህ በዜሮ ያካፍላል።", help: "መጀመሪያ ቁጥሩ 0 አለመሆኑን ያረጋግጡ።" },
  }),
  resultTooLarge: (): Message => ({
    en: { problem: "The result is too large for a whole number.", help: "The largest is 2147483647. Decimals can be larger: write 1.0 instead of 1." },
    am: { problem: "ውጤቱ ለሙሉ ቁጥር በጣም ትልቅ ነው።", help: "ትልቁ 2147483647 ነው። አስርዮሽ ሊበልጥ ይችላል፤ በ1 ፋንታ 1.0 ይጻፉ።" },
  }),
  noSuchItem: (): Message => ({
    en: { problem: "There is no item at this position.", help: "Positions start at 0, so the last one is one less than the length." },
    am: { problem: "በዚህ ቦታ ላይ ምንም የለም።", help: "ቦታዎች ከ0 ይጀምራሉ፤ ስለዚህ የመጨረሻው ከርዝመቱ በአንድ ያንሳል።" },
  }),
  noSuchKey: (): Message => ({
    en: { problem: "The dictionary does not have this key.", help: "Check with in first, or use get with a value for when it is missing." },
    am: { problem: "መዝገቡ ይህ ቁልፍ የለውም።", help: "መጀመሪያ በውስጥ ያረጋግጡ፣ ወይም አግኝ ይጠቀሙ።" },
  }),
  notInList: (): Message => ({
    en: { problem: "The list does not contain this value, so it cannot be removed.", help: "Check with in first." },
    am: { problem: "ዝርዝሩ ይህን ዋጋ ስለሌለው ማስወገድ አይቻልም።", help: "መጀመሪያ በውስጥ ያረጋግጡ።" },
  }),
  notANumber: (): Message => ({
    en: { problem: "This text is not a number.", help: "To ask for a number, use input_number. It asks again until it gets one." },
    am: { problem: "ይህ ጽሑፍ ቁጥር አይደለም።", help: "ቁጥር ለመጠየቅ ቁጥር_ጠይቅ ይጠቀሙ። ቁጥር እስኪያገኝ ድረስ ደግሞ ይጠይቃል።" },
  }),
  noMoreInput: (): Message => ({
    en: { problem: "The program asked for input, but there is no more.", help: "Give it more lines of input." },
    am: { problem: "ፕሮግራሙ ግብዓት ጠይቋል፣ ግን ተጨማሪ የለም።", help: "ተጨማሪ የግብዓት መስመሮች ይስጡት።" },
  }),
  tooDeep: (): Message => ({
    en: { problem: "This calls itself too many times.", help: "Check that it stops at some point." },
    am: { problem: "ይህ ራሱን ከመጠን በላይ ይጠራል።", help: "የሆነ ቦታ ላይ መቆሙን ያረጋግጡ።" },
  }),
  outOfMemory: (): Message => ({
    en: { problem: "The program has no memory left.", help: "It may be creating new values without end." },
    am: { problem: "ፕሮግራሙ ማህደረ ትውስታ ጨርሷል።", help: "ያለማቋረጥ አዳዲስ ዋጋዎችን እየፈጠረ ሊሆን ይችላል።" },
  }),
};

export type MessageId = keyof typeof MESSAGES;

/** What a running program can show besides its own output and the messages above. */
export const RUNTIME_WORDS = {
  true: { en: "true", am: KEYWORDS.true },
  false: { en: "false", am: KEYWORDS.false },
  try_again: { en: "That is not a number. Please try again.\n", am: "ይህ ቁጥር አይደለም። እባክዎ እንደገና ይሞክሩ።\n" },
} satisfies Record<string, Localized>;

/** Messages about something suspicious. The program can still run. */
export const WARNINGS: ReadonlySet<MessageId> = new Set<MessageId>([
  "unusedVariable",
  "unusedSimilar",
  "unusedValue",
  "neverEqual",
  "neverCalled",
]);
