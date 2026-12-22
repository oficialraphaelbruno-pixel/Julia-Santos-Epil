import { describe, expect, it } from "vitest";
import { dueCampaigns } from "@/lib/campaign-calendar";

describe("campanhas com data marcada", () => {
  it("saem no dia, com até 3 dias de folga", () => {
    expect(dueCampaigns("2026-12-22")).toEqual([]);
    expect(dueCampaigns("2026-12-23")).toEqual(["indicacao"]);
    expect(dueCampaigns("2027-01-01")).toEqual([]);
    expect(dueCampaigns("2027-01-02")).toEqual(["fidelidade"]);
    expect(dueCampaigns("2027-01-05")).toEqual(["fidelidade"]);
    expect(dueCampaigns("2027-01-06")).toEqual([]);
    expect(dueCampaigns("2027-01-15")).toEqual(["vale_presente"]);
    expect(dueCampaigns("2028-01-02")).toEqual([]);
  });
});
