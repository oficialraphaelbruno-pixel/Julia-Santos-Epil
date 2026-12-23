import { describe, expect, it } from "vitest";
import { groupCampaignRuns, upcomingCampaigns, type SentLog } from "@/lib/campaign-history";

const log = (template: string, status: SentLog["status"], created_at: string, recipient = "a@x.com"): SentLog => ({ template, status, created_at, recipient });

describe("histórico de campanhas", () => {
  it("agrupa por campanha e dia no fuso do studio e ignora e-mails de agendamento", () => {
    const logs = [
      log("indicacao_campanha", "failed", "2026-12-23T12:37:10Z", "b@x.com"),
      log("indicacao_campanha", "sent", "2026-12-23T12:36:52Z"),
      log("confirmacao", "sent", "2026-12-23T12:00:00Z"),
      log("retorno", "sent", "2026-12-23T01:00:00Z"),
    ];
    const runs = groupCampaignRuns(logs, "America/Sao_Paulo");
    expect(runs.map((r) => [r.name, r.date, r.sent.length, r.failed.length])).toEqual([
      ["Indique uma amiga", "23/12/2026", 1, 1],
      ["Convite de retorno", "22/12/2026", 1, 0],
    ]);
    expect(runs[0].time).toBe("09:36");
    expect(runs[0].sent[0]).toEqual({ email: "a@x.com", opened: null, clicked: false });
  });
  it("mostra só o que ainda vai sair", () => {
    expect(upcomingCampaigns("2026-12-23", [log("indicacao_campanha", "sent", "2026-12-23T12:36:52Z")]).map((c) => c.date)).toEqual(["2027-01-02", "2027-01-15"]);
    expect(upcomingCampaigns("2027-01-16", [])).toEqual([]);
  });
});
