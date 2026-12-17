// ChatAssistant testleri: otomatik okuma yok, tek seferlik onay akışı,
// allow_external doğru gönderilir, kaynak satırı, aria-live.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ChatAssistant from "../components/ChatAssistant";
import { sourceLine } from "../components/chat-utils";
import { HEALTH_RESPONSE, latestContext, renderInApp } from "./helpers";
import { fetchChatStatus, fetchHealth, sendChatMessage } from "../api";

vi.mock("../api", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchHealth: vi.fn(),
  fetchDrugs: vi.fn(async () => []),
  fetchChatStatus: vi.fn(),
  sendChatMessage: vi.fn(),
}));

beforeEach(() => {
  window.localStorage.clear();
  vi.mocked(fetchHealth).mockResolvedValue(HEALTH_RESPONSE);
  vi.mocked(fetchChatStatus).mockResolvedValue({
    external_enabled: true,
    consent_required: true,
    providers: [{ name: "groq", enabled: true, model: "qwen" }],
  });
  vi.mocked(sendChatMessage).mockResolvedValue({
    reply: "Parol ağrı kesicidir.",
    intent: "usage",
    source: "local",
    model: null,
    suggestions: [],
    disclaimer: "Bilgilendirme amaçlıdır.",
  });
});

describe("ChatAssistant", () => {
  it("onay istenir, 'Katalog yanıtıyla devam et' ile allow_external=false gider", async () => {
    const user = userEvent.setup();
    renderInApp(<ChatAssistant />);

    // Pencereyi aç (giriş üst çubuktaki "Asistan" düğmesidir; testte context
    // üzerinden açılır); /chat/status işlenip anahtar basılana kadar bekle
    await act(async () => {
      latestContext.current?.setChatOpen(true);
    });
    await waitFor(() => expect(screen.getByLabelText("Sorunuzu yazın")).toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole("switch", { name: /Dış yapay zekâ/ })).toBeInTheDocument());

    // Soru gönder
    await user.type(screen.getByLabelText("Sorunuzu yazın"), "Parol nedir?");
    await user.click(screen.getByRole("button", { name: "Gönder" }));

    // Tek seferlik onay kartı çıkar; istek henüz gitmemiş olur
    expect(
      await screen.findByText("Sorularınız ve ilaç listeniz dış servise gider."),
    ).toBeInTheDocument();
    expect(sendChatMessage).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Katalog yanıtıyla devam et" }));

    expect(await screen.findByText("Parol ağrı kesicidir.")).toBeInTheDocument();
    expect(sendChatMessage).toHaveBeenCalledWith(
      "Parol nedir?",
      [],
      null,
      false, // allow_external
    );
    // Kaynak satırı
    expect(screen.getByText("Katalog yanıtı — internet gerekmez")).toBeInTheDocument();
  });

  it("'Kabul et' ile allow_external=true gönderilir ve tercih saklanır", async () => {
    const user = userEvent.setup();
    renderInApp(<ChatAssistant />);

    await act(async () => {
      latestContext.current?.setChatOpen(true);
    });
    await waitFor(() => expect(screen.getByLabelText("Sorunuzu yazın")).toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole("switch", { name: /Dış yapay zekâ/ })).toBeInTheDocument());
    // fireEvents.change: onay akışı değere bağlıdır; tuş vuruşu yarışını devre dışı bırakır
    const { fireEvent } = await import("@testing-library/react");
    fireEvent.change(screen.getByLabelText("Sorunuzu yazın"), {
      target: { value: "Etkileşim var mı?" },
    });
    await user.click(screen.getByRole("button", { name: "Gönder" }));
    await user.click(screen.getByRole("button", { name: "Kabul et" }));

    expect(await screen.findByText("Parol ağrı kesicidir.")).toBeInTheDocument();
    expect(sendChatMessage).toHaveBeenCalledWith(
      "Etkileşim var mı?",
      [],
      null,
      true,
    );
    // Tercih localStorage'a yazıldı; ikinci soru onay istemeden gider
    expect(window.localStorage.getItem("pharmacare-chat-external")).toBe("1");

    await user.type(screen.getByLabelText("Sorunuzu yazın"), "İkinci soru");
    await user.click(screen.getByRole("button", { name: "Gönder" }));
    // İki soru -> iki yanıt kartı (aynı mock yanıtı)
    expect((await screen.findAllByText("Parol ağrı kesicidir.")).length).toBe(2);
    expect(
      screen.queryByText("Sorularınız ve ilaç listeniz dış servise gider."),
    ).not.toBeInTheDocument();
    expect(sendChatMessage).toHaveBeenCalledTimes(2);
  });

  it("dış kaynak yanıtlarında 'Yanıt kaynağı: <sağlayıcı> · <model>' satırı gelir", async () => {
    vi.mocked(sendChatMessage).mockResolvedValue({
      reply: "Groq yanıtı.",
      intent: "usage",
      source: "groq",
      model: "qwen/qwen3-8b",
      suggestions: [],
      disclaimer: "d",
    });
    // Tercih önceden verilmiş: onay çıkmaz
    window.localStorage.setItem("pharmacare-chat-external", "1");

    const user = userEvent.setup();
    renderInApp(<ChatAssistant />);
    await act(async () => {
      latestContext.current?.setChatOpen(true);
    });
    await user.type(screen.getByLabelText("Sorunuzu yazın"), "merhaba");
    await user.click(screen.getByRole("button", { name: "Gönder" }));

    expect(await screen.findByText("Groq yanıtı.")).toBeInTheDocument();
    expect(screen.getByText("Yanıt kaynağı: groq · qwen/qwen3-8b")).toBeInTheDocument();
    // Otomatik sesli okuma yok: yalnız "Oku" düğmesi vardır
    expect(screen.getByRole("button", { name: "Bu yanıtı sesli oku" })).toBeInTheDocument();
  });

  it("sourceLine yardımcısı doğru metni üretir", () => {
    expect(sourceLine("local", null)).toBe("Katalog yanıtı — internet gerekmez");
    expect(sourceLine("groq", "qwen")).toBe("Yanıt kaynağı: groq · qwen");
  });
});
