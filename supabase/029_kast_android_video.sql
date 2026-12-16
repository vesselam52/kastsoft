-- KAST: Android sürümü, tanıtım videosu ve ekran görüntüleri; anasayfada en öne
-- Supabase > SQL Editor'de bir kez çalıştır. Tekrar çalıştırmak zarar vermez.

update public.products set
  platforms = '{"Windows 10/11","Android"}',
  video_url = 'media/kast.mp4',
  screenshots = '{media/kast.jpg,media/kast-6-geri-bildirim-isi-haritasi.jpg,media/kast-3-inceleme-formu.jpg,media/kast-2-ana-sayfa.jpg}',
  featured = true,
  sort = 0,
  description = case when description->>'tr' like '%Android%' then description else jsonb_build_object(
    'tr', replace(description->>'tr', 'Windows uygulamasıdır', 'Windows ve Android uygulamasıdır')
          || E'\n\nPlatformlar: Windows 10/11 (64 bit) bilgisayar ve Android telefon. Pro lisansı 3 cihaza kadar geçer; bilgisayarında da telefonunda da aynı hesapla kullanırsın.',
    'en', replace(description->>'en', 'KAST is a Windows app', 'KAST is a Windows and Android app')
          || E'\n\nPlatforms: Windows 10/11 (64-bit) PC and Android phone. A Pro license covers up to 3 devices, so you can use the same account on your computer and your phone.'
  ) end
where slug = 'kast';

-- Ücretsiz sürüm sayfasında da aynı video ve görseller görünsün
update public.products set
  video_url = 'media/kast.mp4',
  screenshots = '{media/kast.jpg,media/kast-6-geri-bildirim-isi-haritasi.jpg,media/kast-3-inceleme-formu.jpg,media/kast-2-ana-sayfa.jpg}'
where slug = 'kast-ucretsiz';

select slug, platforms, video_url, featured, sort, gumroad_url from public.products where slug in ('kast', 'kast-ucretsiz');
