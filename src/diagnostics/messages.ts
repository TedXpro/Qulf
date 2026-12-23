import { KEYWORDS, type Language } from "../language/vocabulary.ts";

/** What is wrong, in plain words, and what to do about it. */
export interface Wording {
  readonly problem: string;
  readonly help: string;
}

export type Message = Readonly<Record<Language, Wording>>;

/** The spelling of a replacement in Amharic: only keywords differ. */
function inAmharic(replacement: string): string {
  return (KEYWORDS as Record<string, string>)[replacement] ?? replacement;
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
};

export type MessageId = keyof typeof MESSAGES;
