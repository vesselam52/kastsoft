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
| `supabase/002_yonetim.sql` | Yönetim paneli tabloları (ayarlar, kategoriler, kampanyalar, sayfalar, çeviriler, istatistik, işlem kayıtları) |
| `supabase/003_temsilci.sql` | Temsilci sistemi (başvurular, aylık satışlar, seviyeler, mini CRM, vitrin, sıralama) |
| `supabase/004_gumroad.sql` | Gumroad satışlarının otomatik alınması (Ping), rapor yükleme, hatırlatmalar |
| `supabase/005_gumroad_ilet.sql` | Ping'i Gumroad'daki önceki adrese (KAST lisans sistemi) de iletme |
| `supabase/006_magaza.sql` | Satın alımlar (Kütüphanem), yorum/puan, favoriler, Gold üyelik |
| `supabase/007_jeton.sql` | Jeton hareketleri: Gumroad'dan jeton paketi satılınca jeton otomatik yüklenir |
| `supabase/008_basvuru_gumroad.sql` | Temsilci başvurusunda Gumroad e-postası |
| `supabase/009_topluluk.sql` | Topluluk ve Tanış: profil, takip, arkadaşlık, gönderi, mesaj, grup, bildirim, engelle/şikayet, uyum skoru, sanal hediyeler |
| `supabase/010_moderasyon.sql` | Şikayet yönetimi, topluluk istatistikleri |
| `supabase/012_buyume.sql
- `supabase/013_kullanici_adi.sql`: kullanıcı adı seçimi (haftada 1), Google adının gizlenmesi, eski ad yönlendirmesi` | Blog, istek kutusu, doğrulama, bülten, Gold etkinlikleri, davet et kazan, canlı satış, Kast kayıtları |
| `supabase/011_oyunlar.sql` | Oyunlar: okey, batak, tavla, satranç odaları, botlar, sohbet, skor tablosu, turnuvalar (bahis yok) |
| `supabase/functions/kast/` | Kast yapay zekâ asistanı (Edge Function, "Verify JWT" kapalı, `ANTHROPIC_API_KEY` gizli değişkeni ister; yoksa site kendi öneri motorunu kullanır) |
| `supabase/functions/gumroad-ping/` | Gumroad Ping alıcısı (Edge Function, "Verify JWT" kapalı) |
| `tasarim-onerileri/` | Marka kararı ve logolar |

## Supabase kurulumu (bir kez)

1. https://supabase.com adresinde ücretsiz proje aç.
2. **SQL Editor > New query** içine `supabase/schema.sql` dosyasının tamamını yapıştır, **Run**. Sonra aynısını sırayla `002_yonetim.sql`, `003_temsilci.sql`, `004_gumroad.sql`, `005_gumroad_ilet.sql`, `006_magaza.sql`, `007_jeton.sql`, `008_basvuru_gumroad.sql`, `009_topluluk.sql`, `010_moderasyon.sql` `011_oyunlar.sql` ve `012_buyume.sql` için yap. Edge Functions bölümünde `gumroad-ping` adıyla `supabase/functions/gumroad-ping/index.ts` içeriğini yayınla ve ayarlarından JWT doğrulamasını kapat; Ping adresi panelde Gumroad bağlantısı bölümünde görünür.
3. **Project Settings > API** sayfasından `Project URL` ve `anon public` anahtarını al.
4. Proje klasöründe `.env` dosyası oluştur (`.env.example` örneğine bak) ve bu iki değeri yaz.
5. **Authentication > URL Configuration** kısmına sitenin adresini ekle (ör. `https://vesselam52.github.io/kastsoft/**` ve `http://localhost:4321/**`).
6. Google ile giriş için: **Authentication > Providers > Google** aç, Google Cloud'dan alınan kimlik bilgilerini gir.
7. Sitede kendi e-postanla kayıt ol, sonra `schema.sql` dosyasının en altındaki "İLK YÖNETİCİ" satırını kendi e-postanla çalıştır. Artık menüde **Yönetim** görünür.

## GitHub Pages'e yayın

Kod: https://github.com/vesselam52/kastsoft

```powershell
npm run deploy
```

Bu komut siteyi derler ve `gh-pages` dalına yükler. Site: https://vesselam52.github.io/kastsoft/ (1-2 dakikada güncellenir). Supabase bilgileri `.env` dosyasından alınır.

Alan adı alınınca (ör. kastsoft.app): `BASE_PATH=/` ve `SITE_URL=https://kastsoft.app` ile yayınla.

## Temsilci linkleri nasıl çalışır

- Temsilci linki: `https://.../tr/?ref=TEMSILCI_KODU`
- Ziyaretçi bu linkle gelince kod 30 gün tarayıcıda saklanır.
- "Satın al" düğmesi Gumroad linkine temsilcinin `affiliate_id` değerini ekler, komisyonu Gumroad hesaplar ve öder.
- Temsilcinin `ref_code` ve `gumroad_affiliate_id` bilgileri yönetici tarafından `profiles` tablosuna girilir (2. aşamada panelden yapılacak).
