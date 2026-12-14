-- KastSoft 020: "30 gün" ifadeleri ömür boyu portföy kuralına göre düzeltildi
update public.pages set body = jsonb_build_object(
  'tr', replace(body ->> 'tr', 'Senin linkinle gelen biri 30 gün içinde bir ürün alırsa satışın komisyonu sana yazılır.',
    'Senin linkinle gelip üye olan kişi kalıcı olarak portföyüne eklenir; o kişinin bugün ve ileride yapacağı tüm alışverişlerden süre sınırı olmadan komisyon alırsın.'),
  'en', replace(body ->> 'en', 'If someone who came through your link buys within 30 days, the commission is yours.',
    'Anyone who signs up through your link joins your portfolio for good; you earn commission on everything they buy, now and in the future, with no time limit.'))
where slug = 'temsilci-rehberi';

update public.pages set body = jsonb_build_object(
  'tr', replace(body ->> 'tr', 'Temsilci kodu: bir temsilcinin linkiyle geldiysen 30 gün boyunca saklanır, böylece temsilci komisyonunu alır.',
    'Temsilci kodu: bir temsilcinin linkiyle geldiysen 90 gün saklanır. Bu sürede üye olursan o temsilcinin portföyüne kalıcı olarak bağlanırsın.'),
  'en', replace(body ->> 'en', 'Rep code: if you arrived through a rep''s link it is kept for 30 days so the rep gets their commission.',
    'Rep code: if you arrived through a rep''s link it is kept for 90 days. If you sign up within that time you are permanently linked to that rep''s portfolio.'))
where slug = 'cookies';

update public.i18n_overrides set value = replace(value, '30 gün içinde alırsa', 'üye olursa ömür boyu portföyüne girer,') where key = 'rep.step3.d';

select slug, position('30 gün' in body->>'tr') > 0 as still_30, position('30 days' in body->>'en') > 0 as still_30_en
from public.pages where slug in ('temsilci-rehberi', 'cookies')
union all select 'ovr:' || lang, position('30' in value) > 0, null from public.i18n_overrides where key = 'rep.step3.d';
