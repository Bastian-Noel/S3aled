import { describe, expect, it } from "vitest";
import {
  evaluateAutomationExpression,
  renderAutomationVariables,
} from "./automation-expression.js";

describe("profile automation expressions", () => {
  it("evaluates bounded percentage formulas without executing JavaScript", () => {
    expect(
      evaluateAutomationExpression("min(wallet.balance * 10%, 10) + 10", {
        "wallet.balance": 250,
      }),
    ).toBe(20);
    expect(
      evaluateAutomationExpression(
        "max(budget.limit - period.customer_charge, 0)",
        { "budget.limit": 100, "period.customer_charge": 35 },
      ),
    ).toBe(65);
    expect(() =>
      evaluateAutomationExpression("globalThis.process.exit()", {}),
    ).toThrow();
  });

  it("renders only known mail variables", () => {
    expect(
      renderAutomationVariables(
        "Bonjour {{user.name}}, solde {{wallet.balance}} / {{unknown}}",
        { "user.name": "Ada", "wallet.balance": 12.5 },
      ),
    ).toBe("Bonjour Ada, solde 12.5 / {{unknown}}");
  });
});
