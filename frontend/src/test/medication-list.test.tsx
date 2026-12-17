// MedicationList testleri: uncovered açıkça bildirilir ("etkileşim yok" denmez),
// hızlı ekle aramayla sınırlıdır (max 8), axe.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import MedicationList from "../components/MedicationList";
import { HEALTH_RESPONSE, expectNoAxeViolations, latestContext, renderInApp } from "./helpers";
import { checkInteractions, fetchDrugs, fetchHealth } from "../api";
import type { InteractionsResponse } from "../types";

vi.mock("../api", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchHealth: vi.fn(),
  fetchDrugs: vi.fn(async () => []),
  checkInteractions: vi.fn(),
}));

const emptyResult: InteractionsResponse = {
  has_interaction: false,
  has_warning: false,
  checked_count: 2,
  drugs: ["Parol", "Coraspin"],
  interactions: [],
  tts_warning: "",
  rich_checked: 2,
  uncovered: [],
};

beforeEach(() => {
  vi.mocked(fetchHealth).mockResolvedValue(HEALTH_RESPONSE);
  vi.mocked(checkInteractions).mockResolvedValue(emptyResult);
});

async function addDrugs(names: string[]) {
  const { act } = await import("@testing-library/react");
  await waitFor(() => expect(latestContext.current).not.toBeNull());
  await act(async () => {
    for (const name of names) latestContext.current?.addMedication(name);
  });
}

describe("MedicationList", () => {
  it("uncovered dolu: 'etkileşim verisi yok' der, 'bulunamadı' yeşil kartı çıkmaz", async () => {
    vi.mocked(checkInteractions).mockResolvedValue({
      ...emptyResult,
      uncovered: ["X İlaç"],
      rich_checked: 1,
    });
    renderInApp(<MedicationList />);
    await addDrugs(["Parol", "X İlaç"]);
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: /Etkileşim kontrolü yap/ }));

    expect(await screen.findByText(/etkileşim verisi yok/i)).toBeInTheDocument();
    expect(screen.getAllByText(/X İlaç/).length).toBeGreaterThan(0); // listede + uyarıda
    expect(screen.queryByText(/bilinen bir etkileşim bulunamadı/)).not.toBeInTheDocument();
  });

  it("uncovered boş ve etkileşim yok: net 'bulunamadı' kartı gösterilir", async () => {
    renderInApp(<MedicationList />);
    await addDrugs(["Parol", "Coraspin"]);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /Etkileşim kontrolü yap/ }));
    expect(await screen.findByText(/bilinen bir etkileşim bulunamadı/)).toBeInTheDocument();
    expect(screen.queryByText(/etkileşim verisi yok/i)).not.toBeInTheDocument();
  });

  it("hızlı ekle: arama sonucu en fazla 8 düğme; boş aramada liste yok", async () => {
    // 12 sonuç dönsün; arayüz 8 ile sınırlamalı
    const many = Array.from({ length: 12 }, (_, i) => ({
      brand: `İlaç ${i + 1}`,
      active_ingredient: "Etkin",
      category: "",
      usage: "",
      side_effects: [],
      interacts_with: [],
    }));
    vi.mocked(fetchDrugs).mockResolvedValue(many);

    const user = userEvent.setup();
    renderInApp(<MedicationList />);

    // Boş arama: hiç hızlı ekleme düğmesi yok (kataloğu düğme olarak basmaz)
    expect(screen.queryByRole("button", { name: /İlaç 1 listeye ekle/ })).not.toBeInTheDocument();

    await user.type(screen.getByLabelText(/Katalogda ara/), "par");
    const buttons = await screen.findAllByRole("button", { name: /listeye ekle/ });
    expect(buttons.length).toBe(8);
  });

  it("erişilebilirlik: axe ihlali yok", async () => {
    const { container } = renderInApp(<MedicationList />);
    await waitFor(() => expect(latestContext.current).not.toBeNull());
    await expectNoAxeViolations(container);
  });
});
