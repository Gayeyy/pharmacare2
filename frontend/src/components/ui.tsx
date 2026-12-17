// Paylaşılan temel UI parçaları — dingin ama net medikal tema.
// Tasarım kuralları (tek kaynak: .impeccable/design-pass-spec.md + index.css):
//   - Tek vurgu rengi koyu yeşil (--pc-accent); nötr zeminler ılık kırık beyaz.
//     Yeşil yalnız üç işte: birincil eylem, etkin gezinme, "alındı/tamam" durumu.
//   - Yükseklik bir kez: sayfa panelleri İNCE ÇERÇEVE + 12px yarıçap, gölgesiz;
//     yüzen katmanlar (modal, sohbet, alt bar) yumuşak gölge.
//   - Düğme yükseklik sistemi 44–48px; yarıçap 10px; hap biçim yalnız rozetlerde.
//   - Durumlar ASLA yalnız renkle taşınmaz: renk + ikon + metin birlikte.
//   - Şiddet (MAJOR/MODERATE/MINOR) etiket+renk ve saat dilimi bilgisi
//     ui-meta.ts'te (bileşensiz modül), düğme stilleri yalnız burada
//     tanımlanır; bileşenler kopya tutmaz.
//   - İkonlar lucide-react tek renkli vektör setinden; emoji ikon yok.

import type { ButtonHTMLAttributes, ReactNode } from "react";
import {
  BadgeCheck,
  CircleAlert,
  CircleCheck,
  CircleX,
  FileSearch,
  FlaskConical,
  Info,
  ListChecks,
  TriangleAlert,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ScanResponse } from "../types";

/** Panel stili: ince çerçeve + beyaz zemin + 12px yarıçap (gölge yok). */
export const CARD = "rounded-xl border border-line bg-card";

/** Panelin dolgu varyantı: sayfanın tek güçlü renk bölgesi için (sıradaki doz
 *  panosu gibi). Gölge yok; yalnız birincil vurgu işinde kullanılır. */
export const CARD_FILL = "rounded-xl bg-accent text-white";

/** Panel içi ikincil zemin (satır, boş durum kutusu). */
export const SUBTLE = "bg-subtle";

/** Birincil (solid) vurgu düğmesi zemini — beyaz metinle AA üstü (~6.4:1). */
export const ACCENT_SOLID = "bg-accent text-white hover:bg-accent-strong";

/** İkincil (çerçeveli) düğme: beyaz zemin, belirgin çerçeve, mürekkep metin. */
export const GHOST =
  "inline-flex items-center justify-center gap-2 rounded-[10px] border border-line-strong " +
  "bg-card text-body hover:bg-subtle";

/** Form alanı stili: tek satır metin girişi (arama, SKT, sohbet). */
export const INPUT =
  "w-full rounded-[10px] border border-line bg-card p-3 text-sm text-ink " +
  "placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-accent";

/** Bölüm paneli: başlık + içerik. İkon kutusu yok — başlık kendi başına taşır.
 *  cardClass: panel sınıfını geçmek için (ör. dolgu varyantı CARD_FILL). */
export function Section({
  title,
  cardClass,
  children,
}: {
  title: string;
  icon?: LucideIcon;
  cardClass?: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className={`${CARD} p-5 sm:p-6 ${cardClass ?? ""}`}>
      <h2 className="mb-4 text-base font-bold">{title}</h2>
      {children}
    </section>
  );
}

/** Ana ekran bölüm başlığı: 28px yumuşak yeşil daire içinde yeşil ikon +
 *  18px/700 başlık; sağda isteğe bağlı sessiz eylem. Yalnız ana ekranda,
 *  en çok dört yerde kullanılır. */
export function SectionHeader({
  title,
  icon: Icon,
  action,
}: {
  title: string;
  icon: LucideIcon;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <span
        aria-hidden="true"
        className="grid size-7 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-strong"
      >
        <Icon className="size-4" />
      </span>
      <h2 className="text-base font-bold">{title}</h2>
      {action && <div className="ml-auto flex shrink-0 items-center gap-2">{action}</div>}
    </div>
  );
}

/** Kompakt istatistik kutusu (kart değil): etiket + tablo rakamlı değer.
 *  ton: "accent" yeşil, "warning" kehribar, "danger" kırmızı, "neutral" nötr. */
export function StatChip({
  label,
  value,
  tone = "neutral",
}: {
  label: string;
  value: string;
  tone?: "accent" | "warning" | "danger" | "neutral";
}) {
  const tones = {
    accent: "bg-accent-soft text-accent-strong",
    warning: "bg-warning-soft text-warning",
    danger: "bg-danger-soft text-danger",
    neutral: "bg-info-soft text-body",
  } as const;
  return (
    <span className={`inline-flex items-center gap-2 rounded-[10px] px-3.5 py-2 ${tones[tone]}`}>
      <span className="text-xs font-semibold">{label}</span>
      <span className="pc-num text-base font-bold leading-none">{value}</span>
    </span>
  );
}

/** Durum rozeti: renk + ikon + metin birlikte (asla yalnız renk yok).
 *  Hap biçimli; tablo/satır içi durumlar için. */
export function StatusBadge({
  tone,
  children,
}: {
  tone: "success" | "warning" | "danger" | "neutral";
  children: ReactNode;
}) {
  const tones = {
    success: { cls: "bg-accent-soft text-accent-strong", icon: CircleCheck },
    warning: { cls: "bg-warning-soft text-warning", icon: TriangleAlert },
    danger: { cls: "bg-danger-soft text-danger", icon: CircleAlert },
    neutral: { cls: "bg-info-soft text-body", icon: Info },
  } as const;
  const { cls, icon: Icon } = tones[tone];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ${cls}`}
    >
      <Icon className="size-3.5 shrink-0" aria-hidden="true" />
      {children}
    </span>
  );
}

/** Boş durum: 40px yumuşak yeşil daire içinde yeşil ikon + tek cümle +
 *  isteğe bağlı tek eylem; gri dolgu yok (şartname kalıbı). */
export function EmptyState({
  icon: Icon = Info,
  children,
  action,
}: {
  icon?: LucideIcon;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <span
        aria-hidden="true"
        className="grid size-10 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-strong"
      >
        <Icon className="size-5" />
      </span>
      <p className="min-w-0 flex-1 text-base text-body">{children}</p>
      {action}
    </div>
  );
}

/** Yükleniyor iskeleti: içerik yerini aynı boyutta sakin blokla tutar. */
export function Skeleton({ className = "h-4 w-full" }: { className?: string }) {
  return <span aria-hidden="true" className={`block animate-pulse rounded-[10px] bg-subtle ${className}`} />;
}

const VARIANTS = {
  primary: ACCENT_SOLID,
  danger: "bg-danger text-white hover:bg-danger/85",
  success: ACCENT_SOLID,
  neutral: "rounded-[10px] border border-line-strong bg-card text-body hover:bg-subtle",
} as const;

interface BigButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: keyof typeof VARIANTS;
}

/** Büyük birincil buton (48px yükseklik, 10px yarıçap, yüksek kontrast). */
export function BigButton({ variant = "primary", className = "", ...props }: BigButtonProps) {
  return (
    <button
      {...props}
      className={`inline-flex min-h-12 items-center justify-center gap-2 rounded-[10px] px-5
        text-base font-semibold transition-colors
        disabled:cursor-not-allowed disabled:opacity-40 ${VARIANTS[variant]} ${className}`}
    />
  );
}

/** Üst bar / kompakt düğme (44px dokunma hedefi). */
export function PillButton({ className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-[10px] px-3.5
        text-sm font-semibold transition-colors
        disabled:cursor-not-allowed disabled:opacity-40 ${className}`}
    />
  );
}

/** Küçük sessiz eylem (satır içi ikincil düğme, 44px). */
export function GhostButton({ className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button {...props} className={`${GHOST} min-h-11 px-3.5 text-sm font-semibold ${className}`} />;
}

// ---------------------------------------------------------------------------
// Tarama modu rozeti: sonucun gerçek OCR mi, dosya adı eşleşmesi mi yoksa
// demo/manuel mi olduğunu açıkça gösterir. Renkler durum anlamlıdır:
// yeşil = başarı, amber = dikkat, kırmızı = tehlike, gri = bilgi.
// ---------------------------------------------------------------------------

const METHOD_BADGES: Record<
  ScanResponse["method"],
  { icon: LucideIcon; label: string; className: string }
> = {
  ocr: {
    icon: BadgeCheck,
    label: "Gerçek OCR Eşleşmesi",
    className: "bg-accent-soft text-accent-strong",
  },
  filename: {
    icon: FileSearch,
    label: "Dosya Adı Eşleşmesi (fallback)",
    className: "bg-info-soft text-body",
  },
  demo: {
    icon: FlaskConical,
    label: "Demo / Örnek Veri (gerçek tarama değil)",
    className: "bg-warning-soft text-warning",
  },
  no_match: {
    icon: CircleX,
    label: "Eşleşme Bulunamadı",
    className: "bg-danger-soft text-danger",
  },
  manual: {
    icon: ListChecks,
    label: "Manuel Seçim (katalog kaydı)",
    className: "bg-info-soft text-body",
  },
};

export function MethodBadge({
  method,
  confidence,
}: {
  method: ScanResponse["method"];
  confidence: number;
}) {
  const badge = METHOD_BADGES[method] ?? METHOD_BADGES.demo;
  const Icon = badge.icon;
  return (
    <span
      className={`inline-flex flex-wrap items-center gap-2 rounded-full px-3 py-1.5 text-xs font-bold ${badge.className}`}
    >
      <Icon className="size-4 shrink-0" aria-hidden="true" />
      {badge.label}
      {confidence > 0 && <span className="pc-num font-semibold">· %{confidence} güven</span>}
    </span>
  );
}

/** Uyarı metinlerinde kullanılan tek renkli uyarı ikonu (dekoratif). */
export function AlertIcon({ className = "size-4" }: { className?: string }) {
  return <CircleAlert className={className} aria-hidden="true" />;
}
