import { z } from "zod";
import { defineTool } from "./registry.ts";

const FUNCS: Record<string, (...a: number[]) => number> = {
  sqrt: Math.sqrt,
  abs: Math.abs,
  round: Math.round,
  floor: Math.floor,
  ceil: Math.ceil,
  ln: Math.log,
  log: Math.log10,
  exp: Math.exp,
  min: Math.min,
  max: Math.max,
};
const CONSTS: Record<string, number> = { pi: Math.PI, e: Math.E };

/**
 * Evaluate an arithmetic expression: + - * / % ^, brackets, the functions above, pi and e.
 * "15%" means 0.15. Thousands separators (a comma followed by exactly three digits) and currency
 * signs are ignored. Throws on anything else.
 * A small parser, never eval: the expression comes from a model.
 */
export function calculate(expression: string): number {
  const src = expression
    .replace(/(\d),(?=\d{3}(?!\d))/g, "$1") // 18,000 is a thousands separator; "max(1, 7)" is not
    .replace(/[$€£_\s]/g, "")
    .replace(/×/g, "*")
    .replace(/÷/g, "/")
    .replace(/[−–]/g, "-");
  let i = 0;
  const fail = (): never => {
    throw new Error(`Cannot read the expression at position ${i + 1}`);
  };
  const eat = (ch: string) => {
    if (src[i] !== ch) return false;
    i++;
    return true;
  };

  function primary(): number {
    if (eat("(")) {
      const v = sum();
      if (!eat(")")) fail();
      return v;
    }
    const num = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(src.slice(i));
    if (num) {
      i += num[0].length;
      return Number(num[0]);
    }
    const word = /^[a-z]+/i.exec(src.slice(i));
    if (!word) return fail();
    i += word[0].length;
    const name = word[0].toLowerCase();
    if (eat("(")) {
      const fn = FUNCS[name] ?? fail();
      const args = [sum()];
      while (eat(",") || eat(";")) args.push(sum());
      if (!eat(")")) fail();
      return fn(...args);
    }
    return CONSTS[name] ?? fail();
  }
  function postfix(): number {
    let v = primary();
    // A % directly after a value is a percentage unless another value follows (then it is modulo).
    while (src[i] === "%" && !/[\d(.a-z]/i.test(src[i + 1] ?? "")) {
      i++;
      v /= 100;
    }
    return v;
  }
  function power(): number {
    const base = postfix();
    return eat("^") ? base ** unary() : base;
  }
  function unary(): number {
    if (eat("-")) return -unary();
    if (eat("+")) return unary();
    return power();
  }
  function product(): number {
    let v = unary();
    for (;;) {
      if (eat("*")) v *= unary();
      else if (eat("/")) v /= unary();
      else if (eat("%")) v %= unary();
      else return v;
    }
  }
  function sum(): number {
    let v = product();
    for (;;) {
      if (eat("+")) v += product();
      else if (eat("-")) v -= product();
      else return v;
    }
  }

  if (!src) throw new Error("The expression is empty");
  const value = sum();
  if (i < src.length) fail();
  if (!Number.isFinite(value)) throw new Error("The result is not a finite number");
  return Number(value.toPrecision(12));
}

export const calculator = defineTool({
  name: "calculate",
  title: "Calculated",
  capability: "calculate",
  description:
    "Evaluate an arithmetic expression exactly. Supports + - * / % ^, brackets, sqrt, abs, round, floor, ceil, ln, log, exp, min, max, pi and e. Use it for any arithmetic instead of working it out yourself.",
  input: z.object({
    expression: z.string().describe("The expression to evaluate, such as (18000 * 0.15) / 12"),
  }),
  run: async ({ expression }) => String(calculate(expression)),
  summarize: ({ expression }, output) =>
    output === undefined ? expression : `${expression} = ${output}`,
});
