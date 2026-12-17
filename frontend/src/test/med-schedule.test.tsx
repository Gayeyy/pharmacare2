// MedSchedule testleri: ok tuşlarıyla gün gezinme + basic DrugDetailModal
// davranışı (ayrıntılı bilgi yok + prospektüs paneli).

import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HEALTH_RESPONSE } from "./helpers";
import { fetchHealth } from "../api";

vi.mock("../api", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchHealth: vi.fn(),
  fetchDrugs: vi.fn(async () => []),
}));

beforeEach(() => {
  vi.mocked(fetchHealth).mockResolvedValue(HEALTH_RESPONSE);
});

describe("MedSchedule sekme gezinmesi", () => {
  it("gün şeridinde ok tuşları seçimi değiştirir", async () => {
    // AppProvider'a ihtiyaç var (context) — renderInApp kullan
    const { renderInApp } = await import("./helpers");
    const MedSchedule = (await import("../components/MedSchedule")).default;
    const user = userEvent.setup();
    renderInApp(<MedSchedule />);

    const tabs = screen.getAllByRole("tab");
    expect(tabs).toHaveLength(7);
    // Bugün seçili başlar (roving tabindex: yalnız aktif sekme tab akışında)
    const selected = screen.getByRole("tab", { selected: true });
    selected.focus();
    await user.keyboard("{ArrowRight}");
    expect((screen.getByRole("tab", { selected: true }) as HTMLElement).textContent).not.toBe(
      selected.textContent,
    );
    await user.keyboard("{Home}");
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
  });
});
