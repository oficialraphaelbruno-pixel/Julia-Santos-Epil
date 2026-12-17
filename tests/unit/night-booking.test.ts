import { describe, expect, it } from "vitest";
import { needsNightConfirmation } from "@/lib/night-booking";

const tz = "America/Sao_Paulo";
const rule = { enabled: true, start: "21:00", end: "07:00", until: "12:00" };
// datas em UTC (São Paulo = UTC−3)
describe("agendamento fora do horário", () => {
  it("23h para 7h30 do dia seguinte precisa de confirmação", () => {
    expect(needsNightConfirmation("2027-01-05T02:00:00Z", "2027-01-05T10:30:00Z", tz, rule)).toBe(true);
  });
  it("1h da madrugada para 9h do mesmo dia precisa de confirmação", () => {
    expect(needsNightConfirmation("2027-01-06T04:00:00Z", "2027-01-06T12:00:00Z", tz, rule)).toBe(true);
  });
  it("23h para 14h do dia seguinte não precisa (depois das 12h)", () => {
    expect(needsNightConfirmation("2027-01-05T02:00:00Z", "2027-01-05T17:00:00Z", tz, rule)).toBe(false);
  });
  it("23h para depois de amanhã não precisa", () => {
    expect(needsNightConfirmation("2027-01-05T02:00:00Z", "2027-01-07T10:30:00Z", tz, rule)).toBe(false);
  });
  it("15h para 8h do dia seguinte não precisa (horário normal)", () => {
    expect(needsNightConfirmation("2027-01-05T18:00:00Z", "2027-01-06T11:00:00Z", tz, rule)).toBe(false);
  });
  it("desligado nunca pede", () => {
    expect(needsNightConfirmation("2027-01-05T02:00:00Z", "2027-01-06T10:30:00Z", tz, { ...rule, enabled: false })).toBe(false);
  });
});
