import { readdirSync, readFileSync } from "node:fs";

/** Reads the runtime from the .asm files next to this one. */
export function loadRuntime(): string {
  const folder = new URL("./", import.meta.url);
  const files = readdirSync(folder).filter((name) => name.endsWith(".asm"));
  return files.toSorted().map((name) => readFileSync(new URL(name, folder), "utf8")).join("\n");
}
