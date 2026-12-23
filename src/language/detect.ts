import type { Language } from "./vocabulary.ts";

/**
 * Guesses the language someone is writing in, so that messages can use it too.
 * It is Amharic if most words of the program are in Ge'ez letters.
 */
export function detectLanguage(words: readonly string[]): Language {
  const amharic = words.filter((word) => /\p{Script=Ethiopic}/u.test(word)).length;
  return amharic > words.length / 2 ? "am" : "en";
}
