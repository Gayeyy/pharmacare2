// Erişilebilirlik hook'ları:
//   - useModalA11y: açılır pencereler için odak tuzağı, Escape ile kapatma,
//     kapanınca odağı önceki öğeye geri getirme ve arka plan kaydırmasını
//     kilitleme (WCAG 2.2 — 2.4.3 Focus Order, 2.1.2 No Keyboard Trap).
//   - useTabListNavigation: role="tablist" öğelerinde sol/sağ ok tuşları ile
//     gezinme + Home/End (WAI-ARIA Tabs deseni).

import { useEffect, useRef } from "react";
import type { KeyboardEvent, RefObject } from "react";

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), ' +
  'textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Modal/açılır pencere erişilebilirlik davranışı.
 * @param active  Pencere açıkken true.
 * @param containerRef Pencere kök öğesi (odak tuzağı bu öğenin içinde döner).
 * @param onClose Escape ile kapatma çağrısı.
 */
export function useModalA11y(
  active: boolean,
  containerRef: RefObject<HTMLElement | null>,
  onClose: () => void,
): void {
  // Pencere açılmadan önce odaklı öğeyi sakla; kapanınca geri getir.
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);
  // onClose her render'da yeni bir işlev olabilir; effect yalnız `active`
  // değişince kurulup kırılsın (aksi halde her render'da odak geri atlar).
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!active) return;
    previouslyFocusedRef.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;

    // Arka planı kaydırmaya kapat (layout kaymasını azaltmak için kaydırma
    // çubuğu genişliği korunur).
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
    const previousOverflow = document.body.style.overflow;
    const previousPaddingRight = document.body.style.paddingRight;
    document.body.style.overflow = "hidden";
    if (scrollbarWidth > 0) document.body.style.paddingRight = `${scrollbarWidth}px`;

    // İlk odak: pencere içindeki ilk odaklanabilir öğe; yoksa pencere kökü.
    const focusInitial = () => {
      const container = containerRef.current;
      if (!container) return;
      const target =
        container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)[0] ?? container;
      target.focus();
    };
    // React render'ı bittikten sonra odakla.
    const raf = window.requestAnimationFrame(focusInitial);

    const handleKeyDown = (event: KeyboardEventLike) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const container = containerRef.current;
      if (!container) return;
      const focusable = [
        ...container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      ].filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (focusable.length === 0) {
        event.preventDefault();
        container.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const current = document.activeElement;
      if (event.shiftKey) {
        if (current === first || !container.contains(current)) {
          event.preventDefault();
          last.focus();
        }
      } else if (current === last || !container.contains(current)) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown, true);

    return () => {
      window.cancelAnimationFrame(raf);
      document.removeEventListener("keydown", handleKeyDown, true);
      document.body.style.overflow = previousOverflow;
      document.body.style.paddingRight = previousPaddingRight;
      previouslyFocusedRef.current?.focus();
    };
  }, [active, containerRef]);
}

/** keydown handler tipinin DOM ile uyumu için minimal takma ad. */
type KeyboardEventLike = {
  key: string;
  shiftKey: boolean;
  preventDefault(): void;
  stopPropagation(): void;
};

export interface TabListNavigationOptions {
  /** Sekme sayısı. */
  count: number;
  /** Aktif sekmenin indeksi. */
  activeIndex: number;
  /** Ok tuşlarıyla aktif sekme değiştiğinde çağrılır. */
  onActivate: (index: number) => void;
}

/**
 * role="tablist" kapsayıcısına verilecek onKeyDown + sekme düğmelerine
 * verilecek ref kaydedici döndürür. Sekme düğmeleri tabIndex ile yönetilir:
 * yalnız aktif sekme tab akışındadır (roving tabindex).
 */
export function useTabListNavigation({ count, activeIndex, onActivate }: TabListNavigationOptions) {
  const tabRefs = useRef<(HTMLElement | null)[]>([]);

  const setTabRef = (index: number) => (element: HTMLElement | null) => {
    tabRefs.current[index] = element;
  };

  const onKeyDown = (event: KeyboardEvent) => {
    let next: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      next = (activeIndex + 1) % count;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      next = (activeIndex - 1 + count) % count;
    } else if (event.key === "Home") {
      next = 0;
    } else if (event.key === "End") {
      next = count - 1;
    }
    if (next === null) return;
    event.preventDefault();
    onActivate(next);
    tabRefs.current[next]?.focus();
  };

  return { setTabRef, onKeyDown };
}
