import type { Localized } from "../diagnostics/messages.ts";
import { BUILTINS } from "../language/vocabulary.ts";
import type { ClassInfo } from "./scope.ts";

/**
 * What a value can be, as far as the compiler can tell before the program runs.
 *
 * A type is a set of possibilities. A variable that is sometimes a whole number
 * and sometimes text has the type { Whole, Text }. Types only ever grow while a
 * program is analysed, which is why the analysis always comes to an end.
 */
export type Type = ReadonlySet<Possibility>;

export type SimpleKind = "Whole" | "Decimal" | "Text" | "Bool";

export type Possibility =
  | SimpleKind
  | Place
  /** The variable might not have a value yet. */
  | "Unset"
  /** A function might end without giving back a value. */
  | "Nothing"
  /** There was a mistake here, so nothing more is reported about this value. */
  | "Unknown";

/**
 * All lists, dictionaries or objects created at one place in the program.
 *
 * Telling places apart is what lets one list hold numbers and another hold
 * text, and what shows that two lines of `together` use different lists.
 */
export class Place {
  static #count = 0;
  readonly id = ++Place.#count;
  readonly kind: "List" | "Dictionary" | "Object";
  readonly class: ClassInfo | undefined;
  /** What the items of the list, or the values of the dictionary, can be. */
  items: Type = NOTHING_KNOWN;
  /** What the keys of the dictionary can be. */
  keys: Type = NOTHING_KNOWN;
  /** What each field of the object can be. */
  readonly fields = new Map<string, Type>();

  constructor(kind: Place["kind"], classInfo?: ClassInfo) {
    this.kind = kind;
    this.class = classInfo;
  }
}

export const NOTHING_KNOWN: Type = new Set();
export const WHOLE: Type = new Set(["Whole"]);
export const DECIMAL: Type = new Set(["Decimal"]);
export const NUMBER: Type = new Set(["Whole", "Decimal"]);
export const TEXT: Type = new Set(["Text"]);
export const BOOL: Type = new Set(["Bool"]);
export const UNSET: Type = new Set(["Unset"]);
export const NOTHING: Type = new Set(["Nothing"]);
export const UNKNOWN: Type = new Set(["Unknown"]);

export function union(a: Type, b: Type): Type {
  if (isWithin(b, a)) return a;
  if (isWithin(a, b)) return b;
  return new Set([...a, ...b]);
}

/** Whether everything `inner` can be, `outer` can be too. */
export function isWithin(inner: Type, outer: Type): boolean {
  if (inner.size > outer.size) return false;
  for (const possibility of inner) if (!outer.has(possibility)) return false;
  return true;
}

export function filter(type: Type, keep: (possibility: Possibility) => boolean): Type {
  const kept = [...type].filter(keep);
  return kept.length === type.size ? type : new Set(kept);
}

export const without = (type: Type, removed: Possibility): Type => filter(type, (possibility) => possibility !== removed);

export const isPlace = (possibility: Possibility): possibility is Place => possibility instanceof Place;
export const isNumber = (possibility: Possibility): boolean => possibility === "Whole" || possibility === "Decimal";

/** All places whose contents can be reached from a value of these types. */
export function reachablePlaces(types: Iterable<Type>): Set<Place> {
  const found = new Set<Place>();
  const waiting = [...types];
  for (let type = waiting.pop(); type !== undefined; type = waiting.pop()) {
    for (const possibility of type) {
      if (!isPlace(possibility) || found.has(possibility)) continue;
      found.add(possibility);
      waiting.push(possibility.items, possibility.keys, ...possibility.fields.values());
    }
  }
  return found;
}

/** The kinds that can follow `is`, with a test for each. */
export const KIND_TESTS: ReadonlyMap<string, (possibility: Possibility) => boolean> = new Map([
  ["Object", () => true],
  ["Number", isNumber],
  ...(["Whole", "Decimal", "Text", "Bool"] as const).map(
    (kind) => [kind, (possibility: Possibility) => possibility === kind] as const,
  ),
  ...(["List", "Dictionary"] as const).map(
    (kind) => [kind, (possibility: Possibility) => isPlace(possibility) && possibility.kind === kind] as const,
  ),
]);

/** The name of a kind for use in messages. */
export function nameOf(possibility: Possibility): Localized {
  if (isPlace(possibility) && possibility.class) {
    const { name } = possibility.class;
    return { en: name, am: name };
  }
  const kind = isPlace(possibility) ? possibility.kind : possibility;
  const amharic = (BUILTINS as Record<string, string>)[kind];
  return { en: kind, am: amharic ?? kind };
}

/** Describes a type for use in messages, such as "Whole or Text". */
/**
 * The part of a type that is really known. Checks look at this part only: a
 * mistake elsewhere must neither cause more mistakes here, nor hide any.
 */
export const knownPart = (type: Type): Type => filter(type, (possibility) => possibility !== "Unknown");

export function describe(type: Type): Localized {
  const names = [...knownPart(type)].map(nameOf);
  const list = (language: "en" | "am", separator: string) => [...new Set(names.map((name) => name[language]))].join(separator);
  return { en: list("en", " or "), am: list("am", " ወይም ") };
}

export const NUMBER_NAME: Localized = { en: "a Number", am: BUILTINS.Number };
export const namedKind = (kind: keyof typeof BUILTINS): Localized => ({ en: kind, am: BUILTINS[kind] });
