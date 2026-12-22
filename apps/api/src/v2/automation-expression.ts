export type AutomationVariables = Record<string, number | string>;

export function evaluateAutomationExpression(
  source: string,
  variables: AutomationVariables,
): number {
  if (!source.trim() || source.length > 500)
    throw new Error("Automation formula is empty or too long");
  const tokens = tokenize(source);
  let position = 0;
  const peek = () => tokens[position];
  const take = () => tokens[position++];
  const expression = (): number => {
    let value = term();
    while (peek() === "+" || peek() === "-")
      value = take() === "+" ? value + term() : value - term();
    return value;
  };
  const term = (): number => {
    let value = unary();
    while (peek() === "*" || peek() === "/") {
      const operator = take();
      const right = unary();
      if (operator === "/" && right === 0)
        throw new Error("Division by zero in automation formula");
      value = operator === "*" ? value * right : value / right;
    }
    return value;
  };
  const unary = (): number =>
    peek() === "-"
      ? (take(), -unary())
      : peek() === "+"
        ? (take(), unary())
        : primary();
  const primary = (): number => {
    const token = take();
    if (!token) throw new Error("Unexpected end of automation formula");
    if (token === "(") {
      const value = expression();
      if (take() !== ")")
        throw new Error("Missing closing parenthesis in automation formula");
      return value;
    }
    if (/^\d/u.test(token))
      return token.endsWith("%")
        ? Number(token.slice(0, -1)) / 100
        : Number(token);
    if (/^[a-z]/iu.test(token)) {
      if (peek() === "(") {
        take();
        const args: number[] = [];
        if (peek() !== ")") {
          do {
            args.push(expression());
          } while (peek() === "," && take());
        }
        if (take() !== ")")
          throw new Error("Missing closing function parenthesis");
        return automationFunction(token, args);
      }
      const value = variables[token];
      if (typeof value !== "number")
        throw new Error(`Unknown numeric variable: ${token}`);
      return value;
    }
    throw new Error(`Unexpected token in automation formula: ${token}`);
  };
  const result = expression();
  if (position !== tokens.length)
    throw new Error(
      `Unexpected token in automation formula: ${tokens[position]}`,
    );
  if (!Number.isFinite(result))
    throw new Error("Automation formula result is not finite");
  return result;
}

export function renderAutomationVariables(
  source: string,
  variables: AutomationVariables,
): string {
  return source.replace(
    /\{\{\s*([a-z][a-z0-9_.]*)\s*\}\}/giu,
    (full, key: string) => {
      const value = variables[key];
      return value === undefined
        ? full
        : typeof value === "number"
          ? String(Math.round(value * 1_000_000) / 1_000_000)
          : value;
    },
  );
}

function tokenize(source: string): string[] {
  const tokens =
    source.match(/\d+(?:\.\d+)?%?|[a-z][a-z0-9_.]*|[()+\-*/,]/giu) ?? [];
  const compact = source.replace(/\s+/gu, "");
  if (tokens.join("") !== compact)
    throw new Error("Invalid character in automation formula");
  return tokens.map((token) => token.toLowerCase());
}

function automationFunction(name: string, args: number[]): number {
  if (name === "min" && args.length >= 1) return Math.min(...args);
  if (name === "max" && args.length >= 1) return Math.max(...args);
  if (name === "round" && args.length === 1) return Math.round(args[0]!);
  if (name === "floor" && args.length === 1) return Math.floor(args[0]!);
  if (name === "ceil" && args.length === 1) return Math.ceil(args[0]!);
  if (name === "abs" && args.length === 1) return Math.abs(args[0]!);
  throw new Error(`Unknown function or invalid arguments: ${name}`);
}
