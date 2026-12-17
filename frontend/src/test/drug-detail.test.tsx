// DrugDetailModal testleri: temel katalog (basic) ilaçta "ayrıntılı bilgi yok"
// + Resmî Prospektüs paneli; zengin ilaçta kullanım/yan etki bölümleri.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor } from "@testing-library/react";
import { HEALTH_RESPONSE, expectNoAxeViolations, latestContext, renderInApp } from "./helpers";
import { fetchHealth, fetchLiveDrug } from "../api";
import type { Drug } from "../types";

vi.mock("../api", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchHealth: vi.fn(),
  fetchDrugs: vi.fn(async () => []),
  fetchLiveDrug: vi.fn(),
}));

beforeEach(() => {
  vi.mocked(fetchHealth).mockResolvedValue(HEALTH_RESPONSE);
});

function richDrug(): Drug {
  return {
    brand: "Parol",
    active_ingredient: "Parasetamol",
    category: "Ağrı kesici",
    usage: "Gerekirse 6 saat arayla 500 mg.",
    side_effects: ["Bulantı"],
    interacts_with: ["warfarin"],
  };
}

function basicDrug(): Drug {
  return {
    brand: "Örnek Krem",
    active_ingredient: "Etken Madde",
    category: "Dermatolojik",
    usage: "",
    side_effects: [],
    interacts_with: [],
    basic: true,
    barcode: "8699000000001",
    registrant: "Örnek İlaç A.Ş.",
    suspended: false,
  };
}

describe("DrugDetailModal", () => {
  it("basic ilaçta 'ayrıntılı bilgisi yok' + Resmî Prospektüs düğmesi görünür", async () => {
    renderInApp(<div />);
    await waitFor(() => expect(latestContext.current).not.toBeNull());
    await act(async () => {
      latestContext.current?.openDrugDetail(basicDrug());
    });

    expect(await screen.findByText("Bu ilacın ayrıntılı bilgisi yok")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Resmî prospektüs/ })).toBeInTheDocument();
    // Zengin katalog bölümleri OLMAMALI (uydurma veri yok)
    expect(screen.queryByText("Ne için kullanılır")).not.toBeInTheDocument();
    expect(screen.queryByText("Yan etkiler")).not.toBeInTheDocument();
  });

  it("Resmî Prospektüs tıklaması fetchLiveDrug'u çağırır; hata mesajı sözleşmeden", async () => {
    vi.mocked(fetchLiveDrug).mockResolvedValue({
      ok: false,
      results: [],
      error: "unavailable",
      message: "Prospektüs hizmetine şu an erişilemiyor. Lütfen daha sonra tekrar deneyin.",
    });
    renderInApp(<div />);
    await waitFor(() => expect(latestContext.current).not.toBeNull());
    await act(async () => {
      latestContext.current?.openDrugDetail(basicDrug());
    });

    const user = (await import("@testing-library/user-event")).default.setup();
    await user.click(await screen.findByRole("button", { name: /Resmî prospektüs/ }));
    expect(await screen.findByText(/Prospektüs hizmetine şu an erişilemiyor/)).toBeInTheDocument();
    // Portal araması kısa marka sorgusuyla yapılır (ilk alfabetik öbek)
    expect(fetchLiveDrug).toHaveBeenCalledWith("Örnek");
  });

  it("zengin ilaçta sabit sıradaki bölümler gösterilir", async () => {
    renderInApp(<div />);
    await waitFor(() => expect(latestContext.current).not.toBeNull());
    await act(async () => {
      latestContext.current?.openDrugDetail(richDrug());
    });

    expect(screen.getByText("Ne için kullanılır")).toBeInTheDocument();
    expect(screen.getByText("Yan etkiler")).toBeInTheDocument();
    expect(screen.getByText("Bulantı")).toBeInTheDocument();
    // Kaynak bölümü + kapanış cümlesi
    expect(screen.getByText("Kaynak")).toBeInTheDocument();
    expect(
      screen.getByText("Her zaman kutudaki prospektüsü kontrol edin."),
    ).toBeInTheDocument();
  });

  it("erişilebilirlik: axe ihlali yok (modal açıkken)", async () => {
    const { container } = renderInApp(<div />);
    await waitFor(() => expect(latestContext.current).not.toBeNull());
    await act(async () => {
      latestContext.current?.openDrugDetail(richDrug());
    });
    await expectNoAxeViolations(container);
  });
});
