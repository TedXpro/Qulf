import { isRegister, resultOf, shapeOf, usesOf, type IrFunction, type Register, type Step } from "../ir/ir.ts";
import { liveAtEnd, stepBack, type Live } from "../ir/liveness.ts";

/** Where a value is kept: in a register of the processor, or on the stack. */
export type Place = { readonly register: string } | { readonly slot: number };

/**
 * The registers that hold values. A call may change the temporary ones. The
 * saved ones keep their value, but a function that uses one must save it first.
 * $t8, $t9, $v0, $v1, $f0, $f2 and the $a registers are left for other work.
 */
const TEMPORARY = {
  word: ["$t0", "$t1", "$t2", "$t3", "$t4", "$t5", "$t6", "$t7"],
  double: ["$f4", "$f6", "$f8", "$f10", "$f16", "$f18"],
};
const SAVED = {
  word: ["$s0", "$s1", "$s2", "$s3", "$s4", "$s5", "$s6", "$s7"],
  double: ["$f20", "$f22", "$f24", "$f26", "$f28", "$f30"],
};

export interface Allocation {
  readonly places: ReadonlyMap<number, Place>;
  /** How many values are kept on the stack. */
  readonly slots: number;
  /** The saved registers that are used. */
  readonly saved: readonly string[];
  readonly hasCalls: boolean;
}

interface Node {
  readonly register: Register;
  /** Registers that are needed at the same time, and so cannot share a place. */
  readonly neighbours: Set<Node>;
  /** Registers it is copied from or to. Sharing a place makes the copy unnecessary. */
  readonly partners: Set<Node>;
  /** Whether its value is still needed after a call. */
  crossesCall: boolean;
  /** How much time is lost if it is kept on the stack. */
  cost: number;
}

/** Whether a step calls a function, which can change all temporary registers. */
export function isCall(step: Step): boolean {
  // Turning a number into an object needs memory for it.
  if (step.op === "convert") return step.to.shape === "object" && shapeOf(step.from) !== "bool";
  return step.op === "call" || step.op === "runtime";
}

/**
 * Decides which value lives where, by coloring a graph.
 *
 * Every value is a node, and an edge joins two that are needed at the same
 * time. Giving each node a color, so that no edge joins two of the same color,
 * is the same as giving each value a register. A node with fewer neighbors than
 * there are colors can always be colored last, so those are set aside first.
 */
export function allocateRegisters(irFunction: IrFunction): Allocation {
  const { nodes, hasCalls } = buildGraph(irFunction);

  // Set aside one node after the other.
  const left = new Set(nodes.values());
  const degrees = new Map([...left].map((node) => [node, node.neighbours.size]));
  const stack: Node[] = [];
  while (left.size > 0) {
    let next: Node | undefined;
    for (const node of left) {
      if (degrees.get(node)! < colorsFor(node).length) {
        next = node;
        break;
      }
    }
    // All have too many neighbors. The one that is cheapest to keep on the
    // stack goes first, and may still get a register if it is lucky.
    next ??= [...left].reduce((best, node) => {
      const price = (each: Node) => each.cost / (degrees.get(each)! + 1);
      return price(node) < price(best) ? node : best;
    });
    left.delete(next);
    stack.push(next);
    for (const neighbour of next.neighbours) degrees.set(neighbour, degrees.get(neighbour)! - 1);
  }

  // Color them in the opposite order.
  const colors = new Map<Node, string>();
  const places = new Map<number, Place>();
  let slots = 0;
  for (const node of stack.toReversed()) {
    const taken = new Set([...node.neighbours].map((neighbour) => colors.get(neighbour)));
    const free = colorsFor(node).filter((color) => !taken.has(color));
    const wanted = [...node.partners].map((partner) => colors.get(partner)).find((color) => color && free.includes(color));
    const color = wanted ?? free[0];
    if (color === undefined) {
      places.set(node.register.id, { slot: slots++ });
      continue;
    }
    colors.set(node, color);
    places.set(node.register.id, { register: color });
  }
  const used = new Set(colors.values());
  return { places, slots, hasCalls, saved: [...SAVED.word, ...SAVED.double].filter((name) => used.has(name)) };
}

const classOf = ({ shape }: Register): "word" | "double" => (shape === "decimal" ? "double" : "word");

function colorsFor({ register, crossesCall }: Node): readonly string[] {
  const kind = classOf(register);
  return crossesCall ? SAVED[kind] : [...TEMPORARY[kind], ...SAVED[kind]];
}

function buildGraph({ blocks, parameters }: IrFunction): { nodes: Map<number, Node>; hasCalls: boolean } {
  const nodes = new Map<number, Node>();
  let hasCalls = false;
  const nodeOf = (register: Register): Node => {
    let node = nodes.get(register.id);
    if (!node) {
      node = { register, neighbours: new Set(), partners: new Set(), crossesCall: false, cost: 0 };
      nodes.set(register.id, node);
    }
    return node;
  };
  const connect = (a: Register, b: Register) => {
    if (a.id === b.id || classOf(a) !== classOf(b)) return;
    nodeOf(a).neighbours.add(nodeOf(b));
    nodeOf(b).neighbours.add(nodeOf(a));
  };

  const atEnd = liveAtEnd(blocks);
  for (const block of blocks) {
    const weight = 10 ** Math.min(block.depth, 6);
    const live: Live = new Map(atEnd.get(block));
    stepBack(block.end, live);
    for (const operand of usesOf(block.end)) if (isRegister(operand)) nodeOf(operand).cost += weight;

    for (const step of block.steps.toReversed()) {
      const to = resultOf(step);
      const from = step.op === "copy" && isRegister(step.from) ? step.from : undefined;
      if (to) {
        nodeOf(to).cost += weight;
        // After `a = b` both hold the same, so they may share a place.
        for (const other of live.values()) if (other.id !== from?.id) connect(to, other);
        if (from) {
          nodeOf(to).partners.add(nodeOf(from));
          nodeOf(from).partners.add(nodeOf(to));
        }
      }
      if (isCall(step)) {
        hasCalls = true;
        for (const other of live.values()) if (other.id !== to?.id) nodeOf(other).crossesCall = true;
      }
      stepBack(step, live);
      for (const operand of usesOf(step)) if (isRegister(operand)) nodeOf(operand).cost += weight;
    }
    if (block !== blocks[0]) continue;
    // All parameters arrive at the same time.
    for (const parameter of parameters) {
      for (const other of [...parameters, ...live.values()]) connect(parameter, other);
      nodeOf(parameter);
    }
  }
  return { nodes, hasCalls };
}
