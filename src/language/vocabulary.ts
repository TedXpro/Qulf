/**
 * Every reserved word of Qulf, in both languages.
 *
 * This table is the only place where the words are listed. To change an
 * Amharic word, change it here and in docs/KEYWORDS.md; the tests check that
 * the two agree and that no two words clash.
 *
 * The lexer turns both spellings of a keyword into the same token, so later
 * phases do not need to know which language a program was written in.
 */

/** The languages a program can be written in: English and Amharic. */
export type Language = "en" | "am";

/** Words with a fixed role in the grammar. They can never be used as names. */
export const KEYWORDS = {
  // Definitions
  fn: "ተግባር",
  class: "ክፍል",

  // Doing several things at once
  together: "አብሮ",

  // Choosing and repeating
  if: "ከሆነ",
  elif: "ወይምከሆነ",
  else: "አለበለዚያ",
  while: "እስከሆነ",
  for: "ለእያንዳንዱ",
  in: "ውስጥ",
  to: "እስከ",
  repeat: "ድገም",
  times: "ጊዜ",
  return: "መልስ",
  break: "አቋርጥ",
  continue: "ቀጥል",
  pass: "እለፍ",

  // Logic
  and: "እና",
  or: "ወይም",
  not: "አይደለም",
  is: "ነው",
  true: "እውነት",
  false: "ሐሰት",
} as const;

/**
 * Names that exist before the program starts. To the grammar they are ordinary
 * names; the semantic phase gives them their meaning.
 */
export const BUILTINS = {
  // Kinds of values
  Object: "ነገር",
  Number: "ቁጥር",
  Whole: "ሙሉቁጥር",
  Decimal: "አስርዮሽ",
  Text: "ጽሑፍ",
  Bool: "ቡል",
  List: "ዝርዝር",
  Dictionary: "መዝገብ",

  // Functions
  print: "አትም",
  input: "ጠይቅ",
  input_number: "ቁጥር_ጠይቅ",
  len: "ርዝመት",
  sum: "ድምር",
  pause: "ቆይ",
} as const;

/**
 * Methods of the built-in kinds. They only have a meaning after a dot, so they
 * can also be used as ordinary names.
 */
export const METHODS = {
  add: "ጨምር",
  remove: "አስወግድ",
  get: "አግኝ",
  text: "እንደጽሑፍ",
} as const;

export type Keyword = keyof typeof KEYWORDS;
export type Builtin = keyof typeof BUILTINS;
export type Method = keyof typeof METHODS;

/**
 * Amharic has several letters for the same sound, so one word is often spelled
 * in more than one way: ጽሑፍ and ፅሁፍ are both "text". Each entry maps a letter
 * family to the family it is folded into. A family is 7 consecutive code
 * points, one per vowel.
 */
const SAME_SOUND_FAMILIES: ReadonlyArray<readonly [from: number, to: number]> = [
  [0x1210, 0x1200], // ሐ -> ሀ
  [0x1280, 0x1200], // ኀ -> ሀ
  [0x1220, 0x1230], // ሠ -> ሰ
  [0x12d0, 0x12a0], // ዐ -> አ
  [0x1340, 0x1338], // ፀ -> ጸ
];

const VOWELS_PER_FAMILY = 7;

/** In these two families the 1st and 4th vowel forms also sound the same. */
const FOURTH_FORM_TO_FIRST: ReadonlyMap<number, number> = new Map([
  [0x1203, 0x1200], // ሃ -> ሀ
  [0x12a3, 0x12a0], // ኣ -> አ
]);

/** Rewrites a word so that spellings that sound the same become equal. */
export function foldSpelling(word: string): string {
  let folded = "";
  for (const char of word.normalize("NFC")) {
    let code = char.codePointAt(0)!;
    for (const [from, to] of SAME_SOUND_FAMILIES) {
      if (code >= from && code < from + VOWELS_PER_FAMILY) {
        code = to + (code - from);
        break;
      }
    }
    folded += String.fromCodePoint(FOURTH_FORM_TO_FIRST.get(code) ?? code);
  }
  return folded;
}

function buildLookup<Word extends string>(table: Record<Word, string>): ReadonlyMap<string, Word> {
  const lookup = new Map<string, Word>();
  for (const english of Object.keys(table) as Word[]) {
    lookup.set(english, english);
    lookup.set(foldSpelling(table[english]), english);
  }
  return lookup;
}

const keywordLookup = buildLookup(KEYWORDS);
const builtinLookup = buildLookup(BUILTINS);
const methodLookup = buildLookup(METHODS);

/** Returns the keyword that `word` spells in either language, if it is one. */
export function findKeyword(word: string): Keyword | undefined {
  return keywordLookup.get(foldSpelling(word));
}

/** Returns the built-in name that `word` spells in either language, if it is one. */
export function findBuiltin(word: string): Builtin | undefined {
  return builtinLookup.get(foldSpelling(word));
}

/** Returns the built-in method that `word` spells in either language, if it is one. */
export function findMethod(word: string): Method | undefined {
  return methodLookup.get(foldSpelling(word));
}
