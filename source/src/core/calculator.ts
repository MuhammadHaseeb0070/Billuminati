/**
 * Sandboxed calculator for the calculate() tool. Built on mathjs with a whitelist:
 * numbers, + - * / ^, parentheses and round/min/max/sum/mean/median/abs. Nothing else parses.
 */
import {
  create,
  parseDependencies,
  evaluateDependencies,
  roundDependencies,
  minDependencies,
  maxDependencies,
  sumDependencies,
  meanDependencies,
  medianDependencies,
  absDependencies,
  addDependencies,
  subtractDependencies,
  multiplyDependencies,
  divideDependencies,
  powDependencies,
  unaryMinusDependencies,
  unaryPlusDependencies,
  type MathNode,
} from "mathjs";

const math = create(
  {
    parseDependencies,
    evaluateDependencies,
    roundDependencies,
    minDependencies,
    maxDependencies,
    sumDependencies,
    meanDependencies,
    medianDependencies,
    absDependencies,
    addDependencies,
    subtractDependencies,
    multiplyDependencies,
    divideDependencies,
    powDependencies,
    unaryMinusDependencies,
    unaryPlusDependencies,
  },
  { number: "number" },
);

const ALLOWED_FNS = new Set(["round", "min", "max", "sum", "mean", "median", "abs"]);
const ALLOWED_OPS = new Set(["add", "subtract", "multiply", "divide", "pow", "unaryMinus", "unaryPlus"]);

export class CalculatorError extends Error {}

function checkNode(node: MathNode): void {
  const n = node as MathNode & { type: string; fn?: unknown; args?: MathNode[]; content?: MathNode; value?: unknown; name?: string };
  switch (n.type) {
    case "ConstantNode":
      if (typeof n.value !== "number") throw new CalculatorError("Only numbers are allowed.");
      return;
    case "ParenthesisNode":
      checkNode(n.content!);
      return;
    case "OperatorNode": {
      const fn = String(n.fn);
      if (!ALLOWED_OPS.has(fn)) throw new CalculatorError(`Operator not allowed: ${(n as unknown as { op: string }).op}`);
      n.args!.forEach(checkNode);
      return;
    }
    case "FunctionNode": {
      const fnNode = n.fn as unknown as { type: string; name?: string };
      if (fnNode.type !== "SymbolNode" || !ALLOWED_FNS.has(fnNode.name ?? ""))
        throw new CalculatorError(`Function not allowed: ${fnNode.name ?? "?"}`);
      n.args!.forEach(checkNode);
      return;
    }
    default:
      throw new CalculatorError(`Not allowed in a calculation: ${n.type.replace("Node", "").toLowerCase()}`);
  }
}

/** Normalise friendly input: thousands separators, × ÷ − symbols. */
function clean(expr: string): string {
  return expr
    .replace(/(\d),(?=\d{3}(?:\D|$))/g, "$1")
    .replace(/×/g, "*")
    .replace(/([\d)])\s*x\s*(?=[\d(])/g, "$1*")
    .replace(/÷/g, "/")
    .replace(/[−–]/g, "-");
}

export function calculate(expression: string): number {
  if (typeof expression !== "string" || !expression.trim()) throw new CalculatorError("Empty expression.");
  if (expression.length > 500) throw new CalculatorError("Expression too long.");
  const src = clean(expression);
  let node: MathNode;
  try {
    node = math.parse(src);
  } catch (e) {
    throw new CalculatorError(`Could not parse: ${(e as Error).message}`);
  }
  checkNode(node);
  const out = node.compile().evaluate({});
  if (typeof out !== "number" || !Number.isFinite(out)) throw new CalculatorError("The result is not a finite number.");
  return Math.round(out * 1e6) / 1e6;
}
