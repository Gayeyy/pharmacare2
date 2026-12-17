// Katalogdan hızlı ilaç ekleme — sunucu aramasıyla (fetchDrugs(q, limit)),
// en fazla 8 sonuç. İlaçlarım ve ana ekran ortak kullanır; 23 bin kayıtlık
// temel katalog asla düğme/çip listesi olarak basılmaz, kalanı aramayla.

import { useEffect, useRef, useState } from "react";
import { CircleCheck, LoaderCircle, Plus, Search } from "lucide-react";
import { fetchDrugs } from "../api";
import type { Drug } from "../types";
import { INPUT } from "./ui";

/** Gösterilecek en fazla arama sonucu sayısı. */
const QUICK_ADD_LIMIT = 8;
/** Arama gecikmesi (ms) — her tuşta istek atılmasın. */
const SEARCH_DEBOUNCE_MS = 300;

interface QuickAddProps {
  /** Mevcut ilaç listesi (listede olanlar için rozet/devre dışı). */
  medications: { name: string }[];
  onAdd: (name: string) => void;
  /** "badge": listede olanlar yeşil rozet; "button": devre dışı düğme. */
  listedStyle?: "badge" | "button";
  /** Arama alanını ve sonuçları saran alt boşluk (varsayılan 3). */
  className?: string;
}

export default function QuickAdd({
  medications,
  onAdd,
  listedStyle = "button",
  className = "mt-3",
}: QuickAddProps) {
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<Drug[]>([]);
  const [searching, setSearching] = useState(false);
  const seqRef = useRef(0);

  useEffect(() => {
    const q = query.trim();
    const seq = ++seqRef.current;
    if (q.length === 0) {
      // oxlint-disable-next-line react/set-state-in-effect -- debounce zamanlayıcısı + katalog ağ isteği (fetchDrugs) ile dış senkron; boş sorguda arama durumu sıfırlanır
      setOptions([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    const timer = window.setTimeout(() => {
      fetchDrugs(q, QUICK_ADD_LIMIT)
        .then((drugs) => {
          if (seqRef.current !== seq) return; // eski yanıt — yoksay
          setOptions(drugs.slice(0, QUICK_ADD_LIMIT));
          setSearching(false);
        })
        .catch(() => {
          if (seqRef.current !== seq) return;
          setOptions([]);
          setSearching(false);
        });
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [query]);

  return (
    <div className={className}>
      <label
        htmlFor={`quick-add-${listedStyle}`}
        className="mb-1.5 block text-sm font-medium text-body"
      >
        Katalogda ara
      </label>
      <div className="relative">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
        />
        <input
          id={`quick-add-${listedStyle}`}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="İlaç adı, etken madde veya barkod (örn. parol, Coraspin)"
          className={`${INPUT} pl-9`}
        />
      </div>

      {searching && (
        <p
          role="status"
          className="mt-2 inline-flex items-center gap-2 text-sm font-semibold text-muted"
        >
          <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
          Katalogda aranıyor…
        </p>
      )}

      {!searching && query.trim() && options.length === 0 && (
        <p role="status" className="mt-2 text-sm text-muted">
          "{query.trim()}" ile eşleşen ilaç bulunamadı.
        </p>
      )}

      {!searching && options.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-2" aria-label="Arama sonuçları">
          {options.map((drug) => {
            const inList = medications.some((m) => m.name === drug.brand);
            return (
              <li key={`${drug.brand}-${drug.barcode ?? drug.atc ?? "x"}`}>
                {inList && listedStyle === "badge" ? (
                  <span
                    className="inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-3 py-1.5
                      text-sm font-semibold text-accent-strong"
                  >
                    <CircleCheck className="size-4" aria-hidden="true" />
                    {drug.brand}
                    <span className="font-bold">· Listede</span>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => onAdd(drug.brand)}
                    disabled={inList}
                    aria-label={`${drug.brand} ilacını listeye ekle`}
                    className="inline-flex items-center gap-1.5 rounded-full border border-line bg-card
                      px-3 py-1.5 text-sm font-semibold text-body transition-colors
                      hover:bg-accent-soft hover:text-accent-strong
                      disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {inList ? (
                      <CircleCheck className="size-4" aria-hidden="true" />
                    ) : (
                      <Plus className="size-4 text-accent-strong" aria-hidden="true" />
                    )}
                    {drug.brand}
                    {inList && " (listede)"}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
