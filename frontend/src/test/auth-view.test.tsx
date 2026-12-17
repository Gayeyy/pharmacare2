// AuthView testleri: "Gaye Yazıcı" placeholder'ı yok, ok tuşlarıyla sekme
// gezinmesi, temel akışlar, axe.

import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import AuthView from "../components/AuthView";
import { expectNoAxeViolations } from "./helpers";

function setup() {
  const onLogin = vi.fn();
  const onGuest = vi.fn();
  const view = render(<AuthView onLogin={onLogin} onGuest={onGuest} />);
  return { onLogin, onGuest, ...view };
}

describe("AuthView", () => {
  it("'Gaye Yazıcı' placeholder'ı kaldırılmış; nötr bir örnek var", async () => {
    const user = userEvent.setup();
    setup();
    await user.click(screen.getByRole("tab", { name: "Kayıt" }));
    const nameInput = screen.getByLabelText("Ad Soyad");
    expect(nameInput).toBeInTheDocument();
    // Kayıt formu 'Kayıt' sekmesinde
    expect(nameInput).toHaveAttribute("placeholder", "Adınız Soyadınız");
    expect(screen.queryByPlaceholderText("Gaye Yazıcı")).not.toBeInTheDocument();
  });

  it("sekme ve eylem düğmesi aynı adı taşımaz; etiketler cümle büyük harfiyle", () => {
    setup();
    expect(screen.getByRole("tab", { name: "Giriş" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Giriş yap" })).toBeInTheDocument();
    // Aynı adı taşıyan ikinci öğe yok (yanlış öğeye basma hatasına karşı)
    expect(screen.getAllByRole("tab", { name: /Giriş/ })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: /^Giriş yap$/ })).toHaveLength(1);
  });

  it("demo hesap notu normalde gizlidir; yalnız ?demo=1 ile görünür", () => {
    const plain = setup();
    expect(plain.container.textContent).not.toContain("demo@pharmacare.app");

    const demo = render(
      <AuthView onLogin={vi.fn()} onGuest={vi.fn()} showDemoNote />,
    );
    expect(demo.container.textContent).toContain("demo@pharmacare.app");
  });

  it("ok tuşlarıyla sekme gezinmesi çalışır (WAI-ARIA tabs)", async () => {
    const user = userEvent.setup();
    setup();

    const loginTab = screen.getByRole("tab", { name: "Giriş" });
    const registerTab = screen.getByRole("tab", { name: "Kayıt" });
    expect(loginTab).toHaveAttribute("aria-selected", "true");

    loginTab.focus();
    await user.keyboard("{ArrowRight}");
    expect(registerTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByLabelText("Ad Soyad")).toBeInTheDocument();

    await user.keyboard("{ArrowLeft}");
    expect(loginTab).toHaveAttribute("aria-selected", "true");

    await user.keyboard("{End}");
    expect(registerTab).toHaveAttribute("aria-selected", "true");
  });

  it("misafir akışı onGuest'i çağırır", async () => {
    const { onGuest } = setup();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /Misafir olarak devam et/ }));
    expect(onGuest).toHaveBeenCalledTimes(1);
  });

  it("erişilebilirlik: axe ihlali yok", async () => {
    const { container } = setup();
    await expectNoAxeViolations(container);
  });
});
