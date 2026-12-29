import { describe, expect, it } from "vitest";
import { adNumbers, CONVERSATION_ACTION } from "@/lib/meta-ads-metrics";

describe("números de anúncios", () => {
  it("calcula o custo por conversa", () => {
    const n = adNumbers({ spend: "50.00", inline_link_clicks: "40", actions: [{ action_type: CONVERSATION_ACTION, value: "8" }] });
    expect([n.spendCents, n.conversations, n.costPerConversationCents, n.costPerClickCents]).toEqual([5000, 8, 625, 125]);
  });
  it("sem conversa não divide por zero", () => {
    expect(adNumbers(undefined).costPerConversationCents).toBeNull();
  });
});
