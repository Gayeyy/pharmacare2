// PharmacyFinder testleri: seçim yapılmadan liste yok, atıf satırı,
// nöbetçi listesi bağlantısı, open_now null, yarış düzeltmesi, axe.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import PharmacyFinder from "../components/PharmacyFinder";
import { HEALTH_RESPONSE, PHARMACIES_RESPONSE, expectNoAxeViolations, makePharmacy, renderInApp } from "./helpers";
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

/** İlçe çipleri katlanır: ilk 12 açıktır, kalanı "Tüm ilçeler" düğmesiyle açılır. */
async function openAllDistricts(user = userEvent.setup()) {
  const toggle = screen.queryByRole("button", { name: /Tüm ilçeler/ });
  if (toggle) await user.click(toggle);
  return user;
}

async function selectDistrict(name: string) {
  const user = await openAllDistricts();
  await user.click(screen.getByRole("button", { name }));
}

describe("PharmacyFinder", () => {
  it("39 ilçe tek blokta gösterilmez: ilk 12 + 'Tüm ilçeler'", async () => {
    renderInApp(<PharmacyFinder />);
    // İlk 12 alfabetik ilçe açıktır; Kadıköy (23.) katlıdır.
    expect(screen.getByRole("button", { name: "Adalar" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Beylikdüzü" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Kadıköy" })).not.toBeInTheDocument();

    await openAllDistricts();
    expect(screen.getByRole("button", { name: "Kadıköy" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Tüm ilçeler/ })).not.toBeInTheDocument();
  });

  it("liste sayfayla sınırlıysa 'İlk N / M' yazar ve 'Daha fazla göster' sunar", async () => {
    vi.mocked(fetchNearbyPharmacies).mockResolvedValue({
      ...PHARMACIES_RESPONSE,
      count: 2,
      total: 97,
      pharmacies: [
        makePharmacy({ name: "A Eczanesi" }),
        makePharmacy({ name: "B Eczanesi" }),
      ],
    });
    const user = userEvent.setup();
    renderInApp(<PharmacyFinder />);
    await openAllDistricts(user);
    await user.click(screen.getByRole("button", { name: "Kadıköy" }));

    expect(await screen.findByText("İlk 2 / 97 eczane gösteriliyor")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Daha fazla göster/ }));
    // Aynı arama daha büyük sayfa ile yinelenir
    expect(fetchNearbyPharmacies).toHaveBeenLastCalledWith(
      expect.objectContaining({ query: "Kadıköy", limit: 50 }),
    );
  });

  it("konum ya da semt seçilmeden liste gösterilmez", async () => {
    renderInApp(<PharmacyFinder />);
    expect(
      await screen.findByText(/yukarıdaki "Konumumu kullan" düğmesini kullanın ya da bir/i),
    ).toBeInTheDocument();
    expect(screen.queryByText("Örnek Eczanesi")).not.toBeInTheDocument();
    expect(fetchNearbyPharmacies).not.toHaveBeenCalled();
  });

  it("semt seçilince liste gelir; atıf ve nöbetçi listesi bağlantısı görünür", async () => {
    renderInApp(<PharmacyFinder />);
    await selectDistrict("Kadıköy");

    // Ad hem satırda hem seçili eczane ayrıntısında görünür (ilk sonuç seçili gelir)
    expect((await screen.findAllByText("Örnek Eczanesi")).length).toBeGreaterThan(0);
    expect(fetchNearbyPharmacies).toHaveBeenCalledWith(
      expect.objectContaining({ query: "Kadıköy" }),
    );

    expect(screen.getByText(/© OpenStreetMap katkıları, ODbL 1.0/)).toBeInTheDocument();
    const dutyLink = screen.getByRole("link", { name: /Günlük nöbetçi liste/ });
    expect(dutyLink).toHaveAttribute("href", PHARMACIES_RESPONSE.duty_list_url);
    expect(dutyLink).toHaveAttribute("target", "_blank");
  });

  it("open_now null eczane 'Açılış saati bilinmiyor' der; 'Kapalı' demez", async () => {
    renderInApp(<PharmacyFinder />);
    await selectDistrict("Kadıköy");
    expect((await screen.findAllByText("Örnek Eczanesi")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Açılış saati bilinmiyor").length).toBeGreaterThan(0);
    expect(screen.queryByText(/^Kapalı$/)).not.toBeInTheDocument();
  });

  it("sunucu hata verirse açıklayıcı bant + Tekrar dene çıkar; uydurma liste yok", async () => {
    vi.mocked(fetchNearbyPharmacies).mockRejectedValue(new Error("ağ hatası"));
    renderInApp(<PharmacyFinder />);
    await selectDistrict("Kadıköy");
    expect(await screen.findByText(/Eczane listesi alınamadı/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Tekrar dene/ })).toBeInTheDocument();
    expect(screen.queryByText("Örnek Eczanesi")).not.toBeInTheDocument();
  });

  it("geç dönen eski yanıt yenisini ezmez: yeni arama sonucu kazanır", async () => {
    let resolveSlow: (value: typeof PHARMACIES_RESPONSE) => void = () => undefined;
    vi.mocked(fetchNearbyPharmacies).mockImplementationOnce(
      () =>
        new Promise<typeof PHARMACIES_RESPONSE>((resolve) => {
          resolveSlow = resolve;
        }),
    );
    vi.mocked(fetchNearbyPharmacies).mockResolvedValueOnce({
      ...PHARMACIES_RESPONSE,
      pharmacies: [makePharmacy({ name: "Hızlı Eczane" })],
    });

    const user = userEvent.setup();
    renderInApp(<PharmacyFinder />);

    // İlk istek (semt seçimi, yavaş) havada beklerken ikinci arama çabuk döner
    await openAllDistricts(user);
    await user.click(screen.getByRole("button", { name: "Kadıköy" }));
    await user.type(screen.getByLabelText("Semt veya eczane adı ara"), "Bostancı");
    await user.click(screen.getByRole("button", { name: /Ara/ }));

    expect((await screen.findAllByText("Hızlı Eczane")).length).toBeGreaterThan(0);

    // Sonra yavaş istek döner — eski yanıt ekranı EZMEMELİ
    resolveSlow({
      ...PHARMACIES_RESPONSE,
      pharmacies: [makePharmacy({ name: "Geç Kalan Eczane" })],
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getAllByText("Hızlı Eczane").length).toBeGreaterThan(0);
    expect(screen.queryByText("Geç Kalan Eczane")).not.toBeInTheDocument();
  });

  it("erişilebilirlik: axe ihlali yok", async () => {
    const { container } = renderInApp(<PharmacyFinder />);
    await selectDistrict("Kadıköy");
    await screen.findAllByText("Örnek Eczanesi");
    await expectNoAxeViolations(container);
  });
});
