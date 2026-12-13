# KastSoft

ertekin'in yazılım ürünlerini tanıtıp sattığı, aynı zamanda topluluk sitesi.
Yol haritası: [YOL-HARITASI.md](YOL-HARITASI.md)

## Bilgisayarda çalıştırma

```powershell
npm install
npm run dev
```

Sonra tarayıcıda http://localhost:4321 adresini aç.

## Klasörler

| Yer | Ne var |
|---|---|
| `src/pages/[lang]/` | Sayfalar (her dil için otomatik oluşur) |
| `src/i18n/` | Çeviri dosyaları (`tr.json`, `en.json`). Yeni dil: dosyayı kopyala, çevir, `index.ts`'e ekle |
| `src/lib/` | Supabase bağlantısı, ürünler, temsilci ref kodu |
| `src/styles/global.css` | "Gece atölyesi" tasarım sistemi |
| `supabase/schema.sql` | Veritabanı tabloları ve güvenlik kuralları |
| `tasarim-onerileri/` | Marka kararı ve logolar |

## Supabase kurulumu (bir kez)

1. https://supabase.com adresinde ücretsiz proje aç.
2. **SQL Editor > New query** içine `supabase/schema.sql` dosyasının tamamını yapıştır, **Run**.
3. **Project Settings > API** sayfasından `Project URL` ve `anon public` anahtarını al.
4. Proje klasöründe `.env` dosyası oluştur (`.env.example` örneğine bak) ve bu iki değeri yaz.
5. **Authentication > URL Configuration** kısmına sitenin adresini ekle (ör. `https://vesselam52.github.io/kastsoft/**` ve `http://localhost:4321/**`).
6. Google ile giriş için: **Authentication > Providers > Google** aç, Google Cloud'dan alınan kimlik bilgilerini gir.
7. Sitede kendi e-postanla kayıt ol, sonra `schema.sql` dosyasının en altındaki "İLK YÖNETİCİ" satırını kendi e-postanla çalıştır. Artık menüde **Yönetim** görünür.

## GitHub Pages'e yayın

1. GitHub'da `kastsoft` adında depo aç ve kodu gönder.
2. Depo **Settings > Pages > Source**: "GitHub Actions" seç.
3. **Settings > Secrets and variables > Actions > Variables** kısmına `PUBLIC_SUPABASE_URL` ve `PUBLIC_SUPABASE_ANON_KEY` ekle.
4. Her `main` gönderiminde site otomatik yayınlanır: `https://vesselam52.github.io/kastsoft/`
5. Alan adı alınınca (ör. kastsoft.app) `BASE_PATH` değişkenini `/` ve `SITE_URL`'yi alan adı yap.

## Temsilci linkleri nasıl çalışır

- Temsilci linki: `https://.../tr/?ref=TEMSILCI_KODU`
- Ziyaretçi bu linkle gelince kod 30 gün tarayıcıda saklanır.
- "Satın al" düğmesi Gumroad linkine temsilcinin `affiliate_id` değerini ekler, komisyonu Gumroad hesaplar ve öder.
- Temsilcinin `ref_code` ve `gumroad_affiliate_id` bilgileri yönetici tarafından `profiles` tablosuna girilir (2. aşamada panelden yapılacak).
