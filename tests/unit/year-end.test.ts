import { describe, expect, it } from "vitest";
import { greetingName } from "@/lib/year-end-campaign";

describe("nome na saudação", () => {
  it("usa o primeiro nome bem escrito", () => {
    expect(greetingName("FABIANA LIMA")).toBe("Fabiana");
    expect(greetingName(" maria eduarda Ruas")).toBe("Maria Eduarda");
    expect(greetingName("Maria de Lourdes")).toBe("Maria");
  });
});
