// Dashboard + ServerBanner testleri: onaylı ana ekran, sunucu yok bandı, axe.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import Dashboard from "../components/Dashboard";
import ServerBanner from "../components/ServerBanner";
import { HEALTH_RESPONSE, PHARMACIES_RESPONSE, expectNoAxeViolations, renderInApp } from "./helpers";
import { fetchHealth, fetchNearbyPharmacies } from "../api";

vi.mock("../api", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchHealth: vi.fn(),
  fetchDrugs: vi.fn(async () => []),
  fetchNearbyPharmacies: vi.fn(async () => PHARMACIES_RESPONSE),
}));

beforeEach(() => {
    window.localStorage.clear();
    vi.mocked(fetchHealth).mockResolvedValue(HEALTH_RESPONSE);
    vi.mocked(fetchNearbyPharmacies).mockResolvedValue(PHARMACIES_RESPONSE);
  });

describe("Dashboard", () => {
  it("onaylı çizim: kişi adı olmayan karşılama + dört bölüm", async () => {
    renderInApp(<Dashboard />);

    // Misafir: saate göre selamlama (Günaydın / İyi günler / İyi akşamlar);
    // uydurma sabit ad (Gaye) yok
    expect(
      screen.getByRole("heading", { name: /^(Merhaba|Günaydın|İyi günler|İyi akşamlar)/ }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Gaye/)).not.toBeInTheDocument();

    // Ana düğme + boş durum kartındaki kısayol: iki yerde de adını söyler
    expect(screen.getAllByRole("button", { name: /İlaç kutusu okut/ }).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Sor" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Eczane" })).toBeInTheDocument();
    expect(screen.getByLabelText("Bugünün dozları")).toBeInTheDocument();
    expect(screen.getByLabelText("Yakın eczaneler")).toBeInTheDocument();

    // Kasıtlı kaldırılanlar: özet kart ızgarası ve katalog senkron düğmesi yok
    expect(screen.queryByText(/Katalog Senkronize Et/)).not.toBeInTheDocument();
    // Eski çalışan davranışlar geri geldi: işlem geçmişi + hızlı ekleme
    expect(screen.getByLabelText("Son işlemler")).toBeInTheDocument();
    expect(screen.getByLabelText("Katalogdan hızlı ekleme")).toBeInTheDocument();
  });

  it("Bugünkü ilaçlarım: ilaç eklendiğinde onay kutusu, saat seçimi ve işlem geçmişi görünür", async () => {
    renderInApp(<Dashboard />);
    await waitFor(() => expect(screen.getByText("Bugünün dozları")).toBeInTheDocument());

    // Context üzerinden ilaç ekle (gerçek kullanıcı ekleme akışının ucu)
    const { act } = await import("@testing-library/react");
    const { latestContext } = await import("./helpers");
    await act(async () => {
      latestContext.current?.addMedication("Parol");
    });

    expect(await screen.findByDisplayValue("Sabah")).toBeInTheDocument();
    const checkbox = screen.getByRole("checkbox", { name: /Parol/ });
    expect(checkbox).not.toBeChecked();

    await act(async () => {
      latestContext.current?.toggleTaken("Parol");
    });
    expect(checkbox).toBeChecked();

    // İşlem geçmişi: ekleme saat damgasıyla listelenir
    expect(await screen.findByText(/Parol ilaç listesine eklendi/)).toBeInTheDocument();
  });

  it("konum yokken yakın eczane listesi gösterilmez", async () => {
    renderInApp(<Dashboard />);
    await waitFor(() => expect(screen.getByText("Yakın eczaneler")).toBeInTheDocument());
    expect(screen.getByText(/Eczane ekranında konumunuzu kullanın/)).toBeInTheDocument();
    expect(screen.queryByText("Örnek Eczanesi")).not.toBeInTheDocument();
    expect(fetchNearbyPharmacies).not.toHaveBeenCalled();
  });

  it("Yakın eczaneler önizlemesi kayıtlı konumla ilk 2 kaydı gösterir", async () => {
    window.localStorage.setItem("pharmacare-last-location", '{"lat":41.05,"lon":28.99}');
    const two = {
      ...PHARMACIES_RESPONSE,
      pharmacies: [
        { ...PHARMACIES_RESPONSE.pharmacies[0], name: "A Eczanesi", distance_km: 0.4 },
        { ...PHARMACIES_RESPONSE.pharmacies[0], name: "B Eczanesi", distance_km: 1.2 },
        { ...PHARMACIES_RESPONSE.pharmacies[0], name: "C Eczanesi", distance_km: 2.2 },
      ],
    };
    vi.mocked(fetchNearbyPharmacies).mockResolvedValue(two);

    renderInApp(<Dashboard />);
    expect(await screen.findByText("A Eczanesi")).toBeInTheDocument();
    expect(screen.getByText("B Eczanesi")).toBeInTheDocument();
    expect(screen.queryByText("C Eczanesi")).not.toBeInTheDocument(); // yalnız ilk 2
    expect(fetchNearbyPharmacies).toHaveBeenCalledWith(expect.objectContaining({ limit: 2 }));
  });

  it("erişilebilirlik: axe ihlali yok", async () => {
    window.localStorage.setItem("pharmacare-last-location", '{"lat":41.05,"lon":28.99}');
    const { container } = renderInApp(<Dashboard />);
    await waitFor(() => expect(screen.getByText("Örnek Eczanesi")).toBeInTheDocument());
    await expectNoAxeViolations(container);
  });
});

describe("ServerBanner", () => {
  it("fetchHealth başarısızsa 'Veri sunucusu bağlı değil' bandı çıkar", async () => {
    vi.mocked(fetchHealth).mockRejectedValue(new Error("ağ hatası"));
    renderInApp(<ServerBanner />);
    expect(await screen.findByText("Veri sunucusu bağlı değil")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Yeniden dene/ })).toBeInTheDocument();
  });

  it("sunucu çevrimiçiyse bant gösterilmez", async () => {
    vi.mocked(fetchHealth).mockResolvedValue(HEALTH_RESPONSE);
    renderInApp(<ServerBanner />);
    await waitFor(() => {
      expect(screen.queryByText("Veri sunucusu bağlı değil")).not.toBeInTheDocument();
    });
  });
});
