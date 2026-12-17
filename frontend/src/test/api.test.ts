// API katmanı testleri: sözleşme alanları, zaman aşımı, ortak hata sınıfı.
// fetch stub'lanır; hiçbir gerçek ağ çağrısı yapılmaz.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  API_URL,
  SERVER_UNREACHABLE_MESSAGE,
  checkInteractions,
  fetchChatStatus,
  fetchDrugs,
  fetchHealth,
  fetchLiveDrug,
  fetchNearbyPharmacies,
  liveDrugErrorMessage,
  makeDemoScan,
  makeManualScan,
  makeNoMatchScan,
  makeUnreachableScan,
  sendChatMessage,
} from "../api";
import { DEMO_DRUG } from "../api";

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

/** Signal'i dinleyen asla kendiliğinden çözülmeyen fetch (zaman aşımı testi). */
function neverRespectingSignalFetch(): ReturnType<typeof vi.fn> {
  return vi.fn((_url: string, init?: RequestInit) => {
    return new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => {
        reject(new DOMException("The operation was aborted.", "AbortError"));
      });
    });
  });
}

beforeEach(() => {
  vi.restoreAllMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("API istemcisi", () => {
  it("API_URL VITE_API_URL'den gelir; yoksa varsayılan", () => {
    const envUrl = import.meta.env.VITE_API_URL as string | undefined;
    expect(API_URL).toBe(envUrl ?? "http://127.0.0.1:8000");
  });

  it("fetchDrugs q ve limit parametrelerini gönderir", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({ count: 1, drugs: [{ brand: "Parol", active_ingredient: "Parasetamol", category: "", usage: "", side_effects: [], interacts_with: [] }] }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const drugs = await fetchDrugs("parol", 8);
    expect(drugs).toHaveLength(1);
    expect(drugs[0].brand).toBe("Parol");
    const url = fetchMock.mock.calls[0][0] as string;
    expect(url).toContain(`${API_URL}/drugs?`);
    expect(url).toContain("q=parol");
    expect(url).toContain("limit=8");
  });

  it("fetchDrugs parametresiz /drugs'u çıplak çağırır", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ count: 0, drugs: [] }));
    vi.stubGlobal("fetch", fetchMock);
    await fetchDrugs();
    expect(fetchMock.mock.calls[0][0]).toBe(`${API_URL}/drugs`);
  });

  it("sendChatMessage allow_external alanını gönderir (sözleşme)", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({ reply: "Katalog yanıtı", intent: "usage", source: "local", model: null, suggestions: [], disclaimer: "d" }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const response = await sendChatMessage("Parol nasıl kullanılır?", ["Parol"], null, false);
    expect(response.source).toBe("local");
    expect(response.model).toBeNull();
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(body).toMatchObject({
      message: "Parol nasıl kullanılır?",
      current_drugs: ["Parol"],
      scanned_drug: null,
      allow_external: false,
    });
  });

  it("checkInteractions uncovered alanını aynen taşır", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        has_interaction: false,
        has_warning: false,
        checked_count: 2,
        drugs: ["Parol", "X İlaç"],
        interactions: [],
        tts_warning: "",
        rich_checked: 1,
        uncovered: ["X İlaç"],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const response = await checkInteractions(["Parol", "X İlaç"]);
    expect(response.uncovered).toEqual(["X İlaç"]);
    expect(response.rich_checked).toBe(1);
  });

  it("fetchHealth yanıtı çözümlenir", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ status: "ok" })));
    const health = await fetchHealth();
    expect(health.status).toBe("ok");
  });

  it("fetchChatStatus consent_required alanını taşır", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      jsonResponse({ external_enabled: true, consent_required: true, providers: [] }),
    ));
    const status = await fetchChatStatus();
    expect(status.consent_required).toBe(true);
  });

  it("fetchNearbyPharmacies limit ve koordinat parametrelerini gönderir", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({ count: 0, pharmacies: [], source: "openstreetmap", attribution: "© OSM", duty_list_url: "https://x", generated_at: "2026-12-05" }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await fetchNearbyPharmacies({ lat: 41.0, lon: 29.0, limit: 2 });
    const url = fetchMock.mock.calls[0][0] as string;
    expect(url).toContain("lat=41");
    expect(url).toContain("lon=29");
    expect(url).toContain("limit=2");
  });

  it("fetchLiveDrug ok=false yanıtında sözleşmedeki mesajı verir", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      jsonResponse({ ok: false, results: [], error: "unavailable", message: "Prospektüs hizmetine şu an erişilemiyor. Lütfen daha sonra tekrar deneyin." }),
    ));
    const response = await fetchLiveDrug("parol");
    expect(response.ok).toBe(false);
    expect(liveDrugErrorMessage(response)).toContain("Prospektüs hizmetine şu an erişilemiyor");
  });

  it("ağ hatasında ApiError.network=true + 'ulaşılamadı' mesajı döner", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    await expect(fetchDrugs("x")).rejects.toMatchObject({
      network: true,
      message: SERVER_UNREACHABLE_MESSAGE,
    });
  });

  it("15 saniyede yanıt gelmeyen istek zaman aşımına uğrar", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", neverRespectingSignalFetch());
    const pending = fetchDrugs("yavaş");
    const assertion = expect(pending).rejects.toMatchObject({ network: true });
    await vi.advanceTimersByTimeAsync(15001);
    await assertion;
    // askıda kalan promise'i temizle
    await pending.catch(() => undefined);
  });

  it("HTTP 401 + detail gövdesinde Türkçe mesaj ApiError'a taşınır", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ detail: "E-posta veya şifre hatalı." }, 401)));
    await expect(fetchDrugs()).rejects.toThrow("E-posta veya şifre hatalı.");
  });
});

describe("Tarama yardımcıları — yanıltıcı veri yok", () => {
  it("makeUnreachableScan ilaç üretmez; elle seçim yönlendirir", () => {
    const scan = makeUnreachableScan();
    expect(scan.drug).toBeNull();
    expect(scan.method).toBe("no_match");
    expect(scan.note).toContain("ulaşılamadı");
  });

  it("makeNoMatchScan suggestions alanını taşır", () => {
    const scan = makeNoMatchScan("eşleşme yok", ["PAROL", "PAROL 500"]);
    expect(scan.drug).toBeNull();
    expect(scan.suggestions).toEqual(["PAROL", "PAROL 500"]);
  });

  it("makeManualScan temel katalog kaydında boş kullanımı uydurmaz", () => {
    const basicDrug = { ...DEMO_DRUG, basic: true as const, usage: "", side_effects: [] };
    const scan = makeManualScan(basicDrug);
    expect(scan.found).toBe(true);
    expect(scan.tts_summary).not.toContain("undefined");
    expect(scan.tts_summary).toContain(basicDrug.brand);
  });

  it("makeDemoScan açıkça 'demo' etiketlidir (yalnız demo modu)", () => {
    const scan = makeDemoScan(DEMO_DRUG, "demo notu");
    expect(scan.method).toBe("demo");
    expect(scan.note).toBe("demo notu");
  });
});
