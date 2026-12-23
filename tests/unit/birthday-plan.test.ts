import { describe, expect, it } from "vitest";
import { birthdayPlan, birthdayWeek, dueBirthdaySteps } from "@/lib/birthday-plan";

describe("campanha de aniversário", () => {
  it("usa a semana de segunda a domingo", () => {
    expect(birthdayWeek("1990-01-22")).toEqual({ monday: "2027-01-18", sunday: "2027-01-24" });
  });
  it("três e-mails: mês, semana e reforço", () => {
    expect(birthdayPlan("1990-01-22").map((s) => s.date)).toEqual(["2027-01-04", "2027-01-18", "2027-01-21"]);
    expect(dueBirthdaySteps("1990-01-22", "2027-01-19")).toEqual(["semana"]);
    expect(dueBirthdaySteps("1990-01-22", "2027-01-17")).toEqual([]);
  });
  it("não manda dois no mesmo dia nem para outros meses", () => {
    expect(birthdayPlan("1990-01-05").map((s) => s.step)).toEqual(["mes", "followup"]);
    expect(birthdayPlan("1990-01-02")).toEqual([]);
    expect(birthdayPlan("1990-02-10")).toEqual([]);
  });
});
