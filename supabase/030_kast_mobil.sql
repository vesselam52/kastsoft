-- KAST Mobil: Android sürümü Ürünler'de ayrı ürün olarak. KAST Pro yine sadece Windows olarak görünür.
-- Supabase > SQL Editor'de bir kez çalıştır. Tekrar çalıştırmak zarar vermez.

insert into public.products (slug, category, title, short, description, price, currency, gumroad_url, cover_url, video_url, screenshots, platforms, featured, published, sort) values
('kast-mobil', 'mobile',
 '{"tr":"KAST Mobil – Android Video Geri Bildirim Uygulaması","en":"KAST Mobile – Video Feedback App for Android"}',
 '{"tr":"KAST artık telefonda: videonu gerçek içerik üreticilerine izlet, nerede kaydırıp geçtiklerini Android''den öğren.","en":"KAST on your phone: let real creators watch your video and see where they scroll away, right from Android."}',
 '{"tr":"KAST''ın Android sürümü. YouTube, Instagram Reels ve TikTok içerik üreticileri için: videonu başka üreticilere izletir; nerede sıkıldıklarını, hangi saniyede kaydırıp geçtiklerini ve neyi beğendiklerini öğrenirsin.\n\nKAST izlenme satmaz, daha iyi video yapmana yardım eder. Beğeni, yorum veya abonelik istenmez; kanalın güvende kalır.\n\nNasıl çalışır: Başkalarının videolarını incele, her inceleme 1 kredi. 3 krediyle videonu sıraya koy, en az 30 kişi izler. Sonuçları tek ekranda gör.\n\nTelefonda bilgisayardaki KAST hesabınla giriş yaparsın; kredilerin ve videoların aynıdır. Kurulum: Gumroad''dan APK dosyasını indir, telefonunda aç ve kur (gerekirse \"bilinmeyen kaynaklardan yükleme\" iznini ver). Lisans anahtarını uygulamadaki Plan sayfasına yapıştır.\n\nGereksinim: Android telefon, internet bağlantısı.","en":"The Android version of KAST for YouTube, Instagram Reels and TikTok creators. Other creators watch your video and tell you where they got bored, the second they would have scrolled away and what worked.\n\nKAST does not sell views; it helps you make a better video. Nobody is asked to like, comment or subscribe, so your channel stays safe.\n\nHow it works: review other videos and earn 1 credit each. Spend 3 credits to queue your video; at least 30 people watch it. See all results on one screen.\n\nSign in with the same KAST account you use on your PC; your credits and videos are shared. Setup: download the APK from Gumroad, open it on your phone and install it (allow installs from unknown sources if asked). Paste your license key into the app''s Plan page.\n\nRequirements: Android phone, internet connection."}',
 5, 'USD', 'https://vesselam.gumroad.com/l/kast',
 'https://public-files.gumroad.com/3ostn37sbbw84hifabh15dg8wl56', 'media/kast.mp4',
 '{media/kast.jpg,media/kast-6-geri-bildirim-isi-haritasi.jpg,media/kast-3-inceleme-formu.jpg}',
 '{"Android"}', true, true, 1)
on conflict (slug) do nothing;

-- KAST Pro: 029'da eklenen Android ibaresini geri al (mobil artık ayrı ürün)
update public.products set
  platforms = '{"Windows 10/11"}',
  description = jsonb_build_object(
    'tr', replace(split_part(description->>'tr', E'\n\nPlatformlar:', 1), 'Windows ve Android uygulamasıdır', 'Windows uygulamasıdır'),
    'en', replace(split_part(description->>'en', E'\n\nPlatforms:', 1), 'KAST is a Windows and Android app', 'KAST is a Windows app'))
where slug = 'kast' and description->>'tr' like '%Android%';

select slug, category, platforms, price, gumroad_url, featured, sort from public.products where slug like 'kast%' order by sort;
