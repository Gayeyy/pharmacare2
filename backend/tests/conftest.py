# -*- coding: utf-8 -*-
"""pytest yapılandırması: backend dizinini import yoluna ekler.

Çalıştırma (proje kökünden):
    backend/.venv/bin/python -m pytest backend/tests -q
"""

import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))
