update public.products set video_url = 'media/tiktok-dj-{lang}.mp4', screenshots = '{media/tiktok-dj.jpg}' where slug = 'tiktok-dj';
update public.products set video_url = 'media/zirve-{lang}.mp4', screenshots = '{media/zirve.jpg}' where slug = 'zirve-bilgi-yarismasi';
select slug, video_url, screenshots from public.products where category = 'streaming';
