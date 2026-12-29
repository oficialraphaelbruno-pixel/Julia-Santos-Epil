import { describe, expect, it } from "vitest";
import { adNumbers, CONVERSATION_ACTION } from "@/lib/meta-ads-metrics";

describe("números de anúncios", () => {
  it("calcula o custo por conversa", () => {
    const n = adNumbers({ spend: "50.00", inline_link_clicks: "40", actions: [{ action_type: CONVERSATION_ACTION, value: "8" }] });
    expect([n.spendCents, n.conversations, n.costPerConversationCents, n.costPerClickCents]).toEqual([5000, 8, 625, 125]);
  });
  it("conta cada agendamento uma vez, mesmo com nomes repetidos", () => {
    const n = adNumbers({ spend: "60.00", actions: [{ action_type: "offsite_conversion.fb_pixel_schedule", value: "3" }, { action_type: "schedule_total", value: "3" }] });
    expect([n.bookings, n.costPerBookingCents]).toEqual([3, 2000]);
  });
  it("sem conversa não divide por zero", () => {
    expect(adNumbers(undefined).costPerConversationCents).toBeNull();
    expect(adNumbers(undefined).costPerBookingCents).toBeNull();
  });
});
