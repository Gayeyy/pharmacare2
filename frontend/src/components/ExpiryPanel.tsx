// SKT (Son Kullanma Tarihi) paneli — tarama sonucu kartlarında gösterilir:
//   - expired: kırmızı ton kart (ikon + metin): "Son kullanma tarihi geçmiş — tarih"
//   - soon:    kehribar ton kart (ikon + metin): 30 gün penceresi
//   - ok:      yeşil ton tek satır "geçerli"
//   - unknown: nötr ton: tarih okunamadı/verilmedi -> onSetExpiry verilmişse
//     derli toplu manuel SKT giriş alanı (MM/YY, MM/YYYY, DD.MM.YYYY,
//     YYYY-MM-DD biçimleri kabul edilir); verilmediyse kısa ipucu satırı.
//     Kesinlikle "geçerli" varsayılmaz.
// Durum bilgisi lastScan üzerinden AppContext'te saklandığı için manuel giriş
// diğer tüm kartlarda da aynı görünür.

import { useState } from "react";
import type { FormEvent } from "react";
import { CircleAlert, CircleCheck, Hourglass, TriangleAlert } from "lucide-react";
import {
  EXPIRY_NOTES,
  EXPIRY_PLACEHOLDER,
  formatExpiryTr,
  parseExpiryInput,
} from "../expiry";
import type { ExpiryStatus } from "../types";

interface ExpiryPanelProps {
  /** "YYYY-MM-DD"; null/undefined => SKT henüz bilinmiyor. */
  expiryDate: string | null | undefined;
  /** "expired" | "soon" | "ok" | "unknown" */
  expiryStatusValue: ExpiryStatus | undefined;
  /** Backend'in (veya son girişin) Türkçe açıklaması. */
  expiryNote?: string;
  /** Verilirse manuel SKT girişi mümkün olur. */
  onSetExpiry?: (isoDate: string) => void;
}

export default function ExpiryPanel({
  expiryDate,
  expiryStatusValue,
  expiryNote,
  onSetExpiry,
}: ExpiryPanelProps) {
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const status: ExpiryStatus = expiryStatusValue ?? "unknown";

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const iso = parseExpiryInput(input);
    if (!iso) {
      setError(
        "Tarih anlaşılmadı. Örnek biçimler: 08/26 · 08.2026 · 31.12.2026 · 2026-12-31",
      );
      return;
    }
    setError(null);
    setInput("");
    onSetExpiry?.(iso);
  };

  // --- Bilinen durumlar: ikon + metin, renk tek başına bilgi taşımaz -------
  if (status === "expired" && expiryDate) {
    return (
      <div
        role="alert"
        className="rounded-xl border border-[#efc4bf] bg-[#fbeae8] p-4 text-[#7a1d15]"
      >
        <p className="flex items-center gap-2 text-sm font-extrabold">
          <CircleAlert className="size-5 shrink-0" aria-hidden="true" />
          Son kullanma tarihi geçmiş — <span className="pc-num">{formatExpiryTr(expiryDate)}</span>
        </p>
        <p className="mt-1 text-sm">{expiryNote ?? EXPIRY_NOTES.expired}</p>
      </div>
    );
  }

  if (status === "soon" && expiryDate) {
    return (
      <div
        role="alert"
        className="rounded-xl border border-[#ebd5ac] bg-[#fbf0dc] p-4 text-[#6e4000]"
      >
        <p className="flex items-center gap-2 text-sm font-extrabold">
          <TriangleAlert className="size-5 shrink-0" aria-hidden="true" />
          Son kullanma tarihi yaklaşıyor —{" "}
          <span className="pc-num">{formatExpiryTr(expiryDate)}</span>
        </p>
        <p className="mt-1 text-sm">{expiryNote ?? EXPIRY_NOTES.soon}</p>
      </div>
    );
  }

  if (status === "ok" && expiryDate) {
    return (
      <p className="flex items-center gap-2 rounded-[10px] border border-[#c4dfd3] bg-[#e6f1ec] px-3 py-2 text-sm font-semibold text-[#0b5540]">
        <CircleCheck className="size-4 shrink-0" aria-hidden="true" />
        Son kullanma tarihi:{" "}
        <span className="pc-num font-bold">{formatExpiryTr(expiryDate)}</span> — geçerli.
      </p>
    );
  }

  // --- SKT bilinmiyor (okunamadı / girilmedi): asla "geçerli" varsayılmaz ---
  if (onSetExpiry) {
    return (
      <form
        onSubmit={handleSubmit}
        className="rounded-xl bg-[#f1efea] p-3.5 ring-1 ring-[#e4e1da]"
      >
        <p className="flex items-center gap-2 text-sm font-bold text-[#3b4148]">
          <Hourglass className="size-4 shrink-0 text-[#0f6b4f]" aria-hidden="true" />
          Son kullanma tarihi okunamadı — isterseniz elle girin
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <label htmlFor="expiry-input" className="sr-only">
            Son kullanma tarihi
          </label>
          <input
            id="expiry-input"
            value={input}
            onChange={(event) => {
              setInput(event.target.value);
              setError(null);
            }}
            placeholder={EXPIRY_PLACEHOLDER}
            inputMode="text"
            className="min-w-0 flex-1 rounded-[10px] border border-[#d8d4cb] bg-white px-3 py-2.5 text-sm
              text-[#15191c] placeholder:text-[#646b73] focus:outline-none focus:ring-2
              focus:ring-[#0f6b4f]"
          />
          <button
            type="submit"
            disabled={!input.trim()}
            className="shrink-0 rounded-[10px] bg-[#0f6b4f] px-3.5 py-2.5 text-sm font-bold text-white
              transition hover:bg-[#0b5540] disabled:cursor-not-allowed disabled:opacity-40"
          >
            Kontrol et
          </button>
        </div>
        {error && (
          <p role="alert" className="mt-2 text-xs font-semibold text-[#b3261e]">
            {error}
          </p>
        )}
      </form>
    );
  }

  return (
    <p className="flex items-center gap-2 rounded-[10px] bg-[#edeeef] px-3 py-2 text-xs font-semibold text-[#3b4148]">
      <Hourglass className="size-4 shrink-0" aria-hidden="true" />
      Kutu üzerindeki son kullanma tarihi okunamadı; durum "bilinmiyor".
    </p>
  );
}
