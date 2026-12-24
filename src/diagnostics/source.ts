/** A piece of the source text, from `start` up to but not including `end`. */
export interface Span {
  readonly start: number;
  readonly end: number;
}

/** A program's text, with the ability to say which line a position is on. */
export class SourceFile {
  readonly name: string;
  readonly text: string;
  readonly #lineStarts: number[] = [0];

  constructor(name: string, text: string) {
    this.name = name;
    this.text = text;
    for (let i = text.indexOf("\n"); i !== -1; i = text.indexOf("\n", i + 1)) {
      this.#lineStarts.push(i + 1);
    }
  }

  /** The line that contains `offset`, counting from 1. */
  lineAt(offset: number): number {
    return this.#lineStarts.findLastIndex((start) => start <= offset) + 1;
  }

  /** The position and text of a line, without its line ending. */
  line(number: number): { start: number; text: string } {
    const start = this.#lineStarts[number - 1] ?? this.text.length;
    const end = this.#lineStarts[number] ?? this.text.length;
    return { start, text: this.text.slice(start, end).replace(/\r?\n$/, "").replaceAll("\r", " ") };
  }
}
