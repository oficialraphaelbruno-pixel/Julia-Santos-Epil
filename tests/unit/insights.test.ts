import { describe, expect, it } from "vitest";
import { changePct, cleanPath, deviceOf, isBot, pageLabel, sourceOf } from "@/lib/insights";

describe("Insights do site", () => {
  it("limpa caminhos (sem token, sem parâmetros, sem painel)", () => {
    expect(cleanPath("/agendamento/AbCdEf_123?x=1")).toBe("/agendamento");
    expect(cleanPath("/duvidas?utm_source=instagram")).toBe("/duvidas");
    expect(cleanPath("/admin/insights")).toBeNull();
    expect(cleanPath("/")).toBe("/");
  });
  it("descobre a origem pelo link ou pelo site anterior", () => {
    const host = "juliasantosepil.com.br";
    expect(sourceOf("/?utm_source=instagram", null, host)).toBe("instagram");
    expect(sourceOf("/quiz?origem=whatsapp", null, host)).toBe("whatsapp");
    expect(sourceOf("/", "https://l.instagram.com/?u=x", host)).toBe("instagram");
    expect(sourceOf("/", "https://www.google.com/", host)).toBe("google");
    expect(sourceOf("/", "", host)).toBe("direto");
    expect(sourceOf("/", "https://juliasantosepil.com.br/duvidas", host)).toBe("direto");
    expect(sourceOf("/", "https://outro.com/", host)).toBe("outro");
  });
  it("ignora robôs e identifica celular", () => {
    expect(isBot("Googlebot/2.1")).toBe(true);
    expect(isBot("Mozilla/5.0 HeadlessChrome/120")).toBe(true);
    expect(isBot("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Mobile/15E148 Safari/604.1")).toBe(false);
    expect(deviceOf("Mozilla/5.0 (Linux; Android 14) Mobile")).toBe("celular");
    expect(deviceOf("Mozilla/5.0 (Windows NT 10.0; Win64; x64)")).toBe("computador");
  });
  it("nomes das páginas e variação", () => {
    expect(pageLabel("/agendar/julia-santos-epil")).toBe("Página de agendamento");
    expect(pageLabel("/agendar/julia-santos-epil/consultar")).toBe("Consultar agendamento");
    expect(changePct(120, 100)).toBe(20);
    expect(changePct(5, 0)).toBeNull();
  });
});
