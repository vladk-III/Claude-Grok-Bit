// Arithmetic for calculators: parsed here once, so a page only ever evaluates a
// checked tree, never text from a model.

export type Formula = ["n", number] | ["v", string] | ["+" | "-" | "*" | "/" | "^", Formula, Formula] | ["f", string, ...Formula[]];

const FUNCTIONS = ["round", "floor", "ceil", "abs", "sqrt", "min", "max"];

/** Parses e.g. "bill * tip percent / 100"; names may contain spaces. Throws when it makes no sense. */
export function parseFormula(text: string, names: string[]): Formula {
  const known = [...names].sort((a, b) => b.length - a.length);
  const src = text.toLowerCase().replace(/×/g, "*").replace(/÷/g, "/").replace(/−/g, "-").replace(/_/g, " ");
  let i = 0;
  const space = () => {
    while (/\s/.test(src[i] ?? "")) i++;
  };
  const eat = (c: string) => {
    space();
    if (src[i] !== c) return false;
    i++;
    return true;
  };
  const word = (w: string) => src.startsWith(w, i) && !/[\p{L}\p{N}]/u.test(src[i + w.length] ?? "");

  const atom = (): Formula => {
    space();
    if (eat("(")) {
      const inner = sum();
      if (!eat(")")) throw new Error(`Missing ")" in: ${text}`);
      return inner;
    }
    if (eat("-")) return ["-", ["n", 0], atom()];
    for (const n of known) {
      if (!word(n.toLowerCase())) continue;
      i += n.length;
      return ["v", n];
    }
    for (const f of FUNCTIONS) {
      if (!word(f)) continue;
      i += f.length;
      if (!eat("(")) throw new Error(`${f} needs brackets in: ${text}`);
      const args = [sum()];
      while (eat(",")) args.push(sum());
      if (!eat(")")) throw new Error(`Missing ")" in: ${text}`);
      return ["f", f, ...args];
    }
    const number = src.slice(i).match(/^\d+(\.\d+)?|^\.\d+/)?.[0];
    if (!number) throw new Error(`Can't read "${src.slice(i, i + 20)}" in: ${text}`);
    i += number.length;
    return eat("%") ? ["n", Number(number) / 100] : ["n", Number(number)];
  };
  const power = (): Formula => {
    const base = atom();
    return eat("^") ? ["^", base, power()] : base;
  };
  const product = (): Formula => {
    let left = power();
    for (;;) {
      if (eat("*")) left = ["*", left, power()];
      else if (eat("/")) left = ["/", left, power()];
      else return left;
    }
  };
  const sum = (): Formula => {
    let left = product();
    for (;;) {
      if (eat("+")) left = ["+", left, product()];
      else if (eat("-")) left = ["-", left, product()];
      else return left;
    }
  };
  const tree = sum();
  space();
  if (i < src.length) throw new Error(`Can't read "${src.slice(i, i + 20)}" in: ${text}`);
  return tree;
}

/** Works a parsed formula out; NaN or Infinity when it can't be. */
export function evalFormula(e: Formula, env: Record<string, number>): number {
  if (e[0] === "n") return e[1];
  if (e[0] === "v") return env[e[1]];
  if (e[0] === "f") {
    const args = e.slice(2).map((x) => evalFormula(x as Formula, env));
    if (e[1] === "round" && args.length > 1) return Math.round(args[0] * 10 ** args[1]) / 10 ** args[1];
    return (Math[e[1] as "max"] as (...n: number[]) => number)(...args);
  }
  const [a, b] = [evalFormula(e[1], env), evalFormula(e[2], env)];
  return e[0] === "+" ? a + b : e[0] === "-" ? a - b : e[0] === "*" ? a * b : e[0] === "/" ? a / b : a ** b;
}
