import { isRegister, nextBlocks, resultOf, usesOf, type Block, type End, type Register, type Step } from "./ir.ts";

/** The registers whose value is still needed, by their id. */
export type Live = Map<number, Register>;

/**
 * Finds which registers are still needed at the end of each block.
 *
 * A register is needed if some later step reads it before it gets a new value.
 * What is needed at the end of a block depends on the blocks after it, and in a
 * loop those come before it again, so this repeats until nothing changes.
 */
export function liveAtEnd(blocks: readonly Block[]): Map<Block, Live> {
  const atStart = new Map<Block, Live>(blocks.map((block) => [block, new Map()]));
  const atEnd = new Map<Block, Live>(blocks.map((block) => [block, new Map()]));
  let hasChanged = true;
  while (hasChanged) {
    hasChanged = false;
    for (const block of blocks.toReversed()) {
      const live = atEnd.get(block)!;
      for (const next of nextBlocks(block)) for (const [id, register] of atStart.get(next)!) live.set(id, register);

      const now: Live = new Map(live);
      stepBack(block.end, now);
      for (const step of block.steps.toReversed()) stepBack(step, now);
      const known = atStart.get(block)!;
      if (now.size === known.size) continue; // it can only grow
      atStart.set(block, now);
      hasChanged = true;
    }
  }
  return atEnd;
}

/** Turns what is needed after a step into what is needed before it. */
export function stepBack(step: Step | End, live: Live): void {
  if (step.op !== "jump" && step.op !== "branch" && step.op !== "return" && step.op !== "never") {
    const result = resultOf(step);
    if (result) live.delete(result.id);
  }
  for (const operand of usesOf(step)) if (isRegister(operand)) live.set(operand.id, operand);
}
