# PharmaCare — Frontend

React 19 + Vite + TypeScript + Tailwind v4 arayüzü.

## Geliştirme

```bash
npm install
npm run dev        # http://localhost:5173
```

## Komutlar

| Komut | İş |
|---|---|
| `npm run dev` | Geliştirme sunucusu |
| `npm run build` | Tip denetimi + üretim derlemesi (`dist/`) |
| `npm run lint` | oxlint |
| `npm test` | Vitest (birim + bileşen + erişilebilirlik) |
| `npm run test:watch` | Testleri izlemeli çalıştırır |

## Backend adresi

Arayüz, `VITE_API_URL` ortam değişkeniyle tanımlanır (varsayılan
`http://127.0.0.1:8000`). Değiştirmek için `.env` dosyası oluşturun:

```bash
cp .env.example .env
```

Sunucu çalışmıyorsa uygulama her sayfanın üstünde "Veri sunucusu bağlı değil"
bandı gösterir; uydurma veri gösterilmez.

## Gizli demo modu

Fuar sunumu için `http://localhost:5173/?demo=1` adresiyle açıldığında üst
barda "Güvenli Tarama" ve "Kritik Etkileşim" demo düğmeleri görünür. Normal
kullanımda bu düğmeler yoktur.
