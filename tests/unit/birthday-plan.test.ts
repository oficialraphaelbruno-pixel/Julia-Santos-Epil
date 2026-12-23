import { describe, expect, it } from "vitest";
import { birthdayPlan, birthdayWeek, dueBirthdaySteps, nextBirthdaySteps } from "@/lib/birthday-plan";

const dates = (b: string, y: number) => birthdayPlan(b, y).map((s) => `${s.step}:${s.date}`);

describe("campanha de aniversário", () => {
  it("usa a semana de segunda a domingo", () => {
    expect(birthdayWeek("1990-01-22", 2027)).toEqual({ monday: "2027-01-18", sunday: "2027-01-24" });
    expect(birthdayWeek("1992-02-29", 2027).monday).toBe("2027-02-22");
  });
  it("três e-mails: mês, semana e reforço, todos os meses", () => {
    expect(dates("1990-01-22", 2027)).toEqual(["mes:2027-01-04", "semana:2027-01-18", "followup:2027-01-21"]);
    expect(dates("1990-02-10", 2027)).toEqual(["mes:2027-02-01", "semana:2027-02-08", "followup:2027-02-11"]);
    expect(dates("1990-04-20", 2028)[0]).toBe("mes:2028-04-01");
    expect(dueBirthdaySteps("1990-03-17", "2027-03-16").map((s) => s.step)).toEqual(["semana"]);
    expect(dueBirthdaySteps("1990-01-22", "2027-01-03")).toEqual([]);
  });
  it("começo do mês: sem dois e-mails juntos e a semana que começa antes também sai", () => {
    expect(dates("1990-05-01", 2027)).toEqual(["semana:2027-04-26", "followup:2027-04-29"]);
    expect(dueBirthdaySteps("1990-01-02", "2026-12-28").map((s) => [s.step, s.year])).toEqual([["semana", 2027]]);
  });
  it("cadastro feito no meio do mês ainda recebe o aviso", () => {
    expect(dueBirthdaySteps("1990-01-22", "2027-01-10").map((s) => s.step)).toEqual(["mes"]);
    expect(dueBirthdaySteps("1990-01-22", "2027-01-19").map((s) => s.step)).toEqual(["semana"]);
  });
  it("não começa antes de janeiro de 2027", () => {
    expect(dates("1990-12-10", 2026)).toEqual([]);
    expect(nextBirthdaySteps("1990-01-22", "2026-12-23").map((s) => s.date)).toEqual(["2027-01-04", "2027-01-18", "2027-01-21"]);
  });
});
