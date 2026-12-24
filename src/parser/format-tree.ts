import type { Expression, FunctionNode, Program, Statement } from "./ast.ts";

/** A tree reduced to what is needed to draw it. */
interface Drawing {
  readonly label: string;
  readonly children: readonly Drawing[];
}

/** Draws the syntax tree of a program with lines and branches. */
export function formatTree(program: Program): string {
  const children = [
    ...program.classes.map(({ name, parent, fields, methods }) =>
      node(parent ? `class ${name.name} (${parent.name})` : `class ${name.name}`, [
        ...fields.map((field) => node(`field ${field.name.name}`, field.value ? [ofExpression(field.value)] : [])),
        ...methods.map(ofFunction),
      ]),
    ),
    ...program.functions.map(ofFunction),
    ...program.body.map(ofStatement),
  ];
  const lines = ["program"];
  draw(children, "", lines);
  return lines.join("\n");
}

function draw(nodes: readonly Drawing[], inset: string, lines: string[]): void {
  nodes.forEach(({ label, children }, index) => {
    const isLast = index === nodes.length - 1;
    lines.push(`${inset}${isLast ? "└── " : "├── "}${label}`);
    draw(children, `${inset}${isLast ? "    " : "│   "}`, lines);
  });
}

const node = (label: string, children: readonly Drawing[] = []): Drawing => ({ label, children });

const ofFunction = ({ name, parameters, body }: FunctionNode): Drawing =>
  node(`fn ${name.name}(${parameters.map((parameter) => parameter.name).join(", ")})`, body.map(ofStatement));

function ofStatement(statement: Statement): Drawing {
  switch (statement.type) {
    case "assign":
      return node(`assign ${statement.operator ?? ""}=`, [ofExpression(statement.target), ofExpression(statement.value)]);
    case "if": {
      const children = [ofExpression(statement.condition), node("then", statement.then.map(ofStatement))];
      if (statement.otherwise.length > 0) children.push(node("else", statement.otherwise.map(ofStatement)));
      return node("if", children);
    }
    case "while":
      return node("while", [ofExpression(statement.condition), node("do", statement.body.map(ofStatement))]);
    case "for": {
      const children = [ofExpression(statement.source)];
      if (statement.end) children.push(node("to", [ofExpression(statement.end)]));
      children.push(node("do", statement.body.map(ofStatement)));
      return node(`for ${statement.names.map(({ name }) => name).join(", ")}`, children);
    }
    case "repeat":
      return node("repeat", [ofExpression(statement.count), node("do", statement.body.map(ofStatement))]);
    case "together":
      return node("together", statement.body.map(ofStatement));
    case "return":
      return node("return", statement.value ? [ofExpression(statement.value)] : []);
    case "expression":
      return ofExpression(statement.value);
    default:
      return node(statement.type);
  }
}

function ofExpression(expression: Expression): Drawing {
  switch (expression.type) {
    case "name":
      return node(`name ${expression.name}`);
    case "number":
      return node(`${expression.isWhole ? "whole" : "decimal"} ${expression.value}`);
    case "bool":
      return node(`bool ${expression.value}`);
    case "text": {
      const [only] = expression.parts;
      if (expression.parts.length === 0) return node('text ""');
      if (expression.parts.length === 1 && typeof only === "string") return node(`text ${JSON.stringify(only)}`);
      return node("text", expression.parts.map((part) => (typeof part === "string" ? node(JSON.stringify(part)) : ofExpression(part))));
    }
    case "list":
      return node("list", expression.items.map(ofExpression));
    case "dictionary":
      return node("dictionary", expression.entries.map(({ key, value }) => node("entry", [ofExpression(key), ofExpression(value)])));
    case "unary":
      return node(expression.operator === "-" ? "negative" : "not", [ofExpression(expression.operand)]);
    case "arithmetic":
    case "comparison":
    case "logic":
      return node(expression.operator, [ofExpression(expression.left), ofExpression(expression.right)]);
    case "call":
      return node("call", [expression.callee, ...expression.arguments].map(ofExpression));
    case "index":
      return node("item", [ofExpression(expression.object), ofExpression(expression.index)]);
    case "member":
      return node(`member ${expression.member.name}`, [ofExpression(expression.object)]);
  }
}
