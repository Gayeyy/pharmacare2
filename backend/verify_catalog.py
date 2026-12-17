# -*- coding: utf-8 -*-
"""drugs_cache.json doğrulama + katalog smoke testi.

Kullanım (backend klasöründen):
    python verify_catalog.py

Kontrol edilenler:
  1. JSON geçerli ve "drugs" bir liste
  2. Her kayıtta zorunlu alanlar dolu (brand, active_ingredient, category,
     usage, side_effects) — interacts_with boş olabilir
  3. Marka adları normalize edildiğinde benzersiz (drug_data overlay anahtarı)
  4. Yerleşik 19 ilaç birebir korunmuş (Parol..Nexium)
  5. Canlı DRUGS kataloğu yükleniyor; resolve_drug_key / find_interactions
     yeni ilaçlarla çalışıyor
"""

import json
import sys
from pathlib import Path

BACKEND = Path(__file__).resolve().parent
CACHE = BACKEND / "data" / "drugs_cache.json"
sys.path.insert(0, str(BACKEND))

from app.drug_data import (  # noqa: E402
    DRUGS,
    entry_ingredients,
    find_interactions,
    normalize_name,
    resolve_drug_key,
)

BUILTIN_BRANDS = [
    "Parol", "Majezik", "Apranax", "Augmentin", "Coraspin", "Arveles",
    "Lansor", "Nurofen", "Dolorex", "Beloc", "Tetradox", "Azitro",
    "Flagyl", "Klacid", "Zinnat", "Aspirin", "Coumadin", "Zyrtec", "Nexium",
]

failures: list[str] = []


def check(label: str, ok: bool, detail: str = "") -> None:
    status = "OK" if ok else "FAIL"
    print(f"  [{status}] {label}" + (f" — {detail}" if detail else ""))
    if not ok:
        failures.append(label)


def main() -> int:
    print("1) drugs_cache.json yapısı")
    try:
        data = json.loads(CACHE.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        print(f"  [FAIL] Dosya okunamadı/geçersiz JSON: {exc}")
        return 1
    drugs = data.get("drugs")
    check("JSON geçerli ve {'drugs': [...]} yapısında", isinstance(drugs, list))
    if not isinstance(drugs, list):
        return 1
    check("En az 400 kayıt", len(drugs) >= 400, f"{len(drugs)} kayıt")

    print("2) Zorunlu alanlar")
    problems = []
    for i, rec in enumerate(drugs):
        brand = str(rec.get("brand") or "").strip()
        if not brand:
            problems.append(f"kayıt {i}: brand eksik")
            continue
        for field in ("active_ingredient", "category", "usage"):
            if not str(rec.get(field) or "").strip():
                problems.append(f"{brand}: {field} eksik")
        if not isinstance(rec.get("side_effects") or [], list) or not rec.get("side_effects"):
            problems.append(f"{brand}: side_effects boş/değil")
    check("Tüm kayıtlarda alanlar dolu", not problems, "; ".join(problems[:5]))

    print("3) Marka benzersizliği (normalize_name anahtarı)")
    keys = [normalize_name(str(r.get("brand") or "")) for r in drugs]
    dups = sorted({k for k in keys if keys.count(k) > 1})
    check("Benzersiz marka anahtarları", not dups, ", ".join(dups) if dups else f"{len(set(keys))} benzersiz")

    print("4) Yerleşik 19 ilaç korundu mu")
    missing = [b for b in BUILTIN_BRANDS if normalize_name(b) not in DRUGS]
    check("Yerleşik ilaçlar DRUGS içinde", not missing, ", ".join(missing) if missing else "19/19 ✓")

    print("5) Canlı katalog")
    check("DRUGS kayıt sayısı", len(DRUGS) >= 400, f"{len(DRUGS)} kayıt")

    print("6) resolve_drug_key — yeni ilaçlar")
    for probe in ("humira", "jardiance", "ozempic", "avamys", "roaccutane", "xarelto"):
        key = resolve_drug_key(probe)
        check(f"resolve_drug_key('{probe}')", key is not None, f"-> {key}")

    print("7) find_interactions — örnek çiftler")
    resolved, inter = find_interactions(["Coumadin", "Brufen"])
    # resolved: [(etiket, [etken maddeler], [etkileşim listesi]), ...]
    labels = ", ".join(label for label, _ings, _inter in resolved)
    check("Coumadin + Brufen çözümlendi", len(resolved) == 2, labels)
    check("Coumadin + Brufen etkileşim üretiyor", len(inter) >= 1,
          "; ".join(f"{i['drug_a']}+{i['drug_b']} [{i['severity']}]"
                    for i in inter))
    resolved2, inter2 = find_interactions(["Lipitor", "Klacid"])
    check("Lipitor + Klacid çözümlendi", len(resolved2) == 2,
          ", ".join(label for label, _ings, _inter in resolved2))
    check("Lipitor + Klacid etkileşim üretiyor", len(inter2) >= 1,
          "; ".join(f"{i['drug_a']}+{i['drug_b']} [{i['severity']}]"
                    for i in inter2))

    print("8) entry_ingredients — yeni ilaç")
    label, ingredients, interactions = entry_ingredients("Jardiance")
    check("entry_ingredients('Jardiance')", bool(label), f"{label} / {ingredients}")

    print()
    if failures:
        print(f"SONUÇ: {len(failures)} kontrol BAŞARISIZ: " + ", ".join(failures))
        return 1
    print(f"SONUÇ: TÜM KONTROLLER GEÇTİ ✓  (katalog: {len(drugs)} kayıt, DRUGS: {len(DRUGS)} kayıt)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
