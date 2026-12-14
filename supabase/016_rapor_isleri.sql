-- 016: Rapordaki onaylı işler (2026-12-14)

-- Yönetici "temsilci gibi gör": panel verisini seçilen temsilci için üret
create or replace function public._rep_dash(uid uuid) returns json
language plpgsql stable security definer set search_path = public as $$
declare me public.profiles; rk int;
begin
  select * into me from public.profiles where id = uid;
  if not found or me.role not in ('rep', 'admin') then raise exception 'FORBIDDEN'; end if;
  select r into rk from (
    select rep_id, rank() over (order by commission desc, sales desc) r from public.rep_sales
    where month = date_trunc('month', now())::date and (sales + gold_subs) > 0) x where rep_id = me.id;
  return json_build_object(
    'profile', json_build_object('username', me.username, 'display_name', me.display_name, 'ref_code', me.ref_code,
       'affiliate', me.gumroad_affiliate_id is not null, 'level', me.rep_level, 'rate', me.commission_rate,
       'bio', me.rep_bio, 'picks', me.rep_picks, 'avatar_url', me.avatar_url),
    'levels', (select value from public.site_settings where key = 'reps'),
    'rank', rk,
    'total_sales', (select coalesce(sum(sales + gold_subs), 0) from public.rep_sales where rep_id = me.id),
    'sales', (select coalesce(json_agg(s order by s.month desc), '[]') from (
        select month, sales, gold_subs, revenue, commission, currency from public.rep_sales where rep_id = me.id) s),
    'clicks_30d', (select count(*) from public.page_views where ref = me.ref_code and at > now() - interval '30 days'),
    'clicks_daily', (select coalesce(json_agg(x order by d), '[]') from (
        select date_trunc('day', at)::date d, count(*) n from public.page_views
        where ref = me.ref_code and at > now() - interval '30 days' group by 1) x),
    'top_pages', (select coalesce(json_agg(x), '[]') from (
        select path, count(*) n from public.page_views where ref = me.ref_code and at > now() - interval '30 days'
        group by path order by n desc limit 8) x),
    'news', (select coalesce(json_agg(n order by n.created_at desc), '[]') from (
        select title, body, created_at from public.rep_announcements where active order by created_at desc limit 10) n)
  );
end $$;
revoke all on function public._rep_dash(uuid) from public, anon, authenticated;

create or replace function public.rep_dashboard() returns json
language sql stable security definer set search_path = public as $$ select public._rep_dash(auth.uid()) $$;
grant execute on function public.rep_dashboard() to authenticated;

create or replace function public.rep_dashboard_as(u text) returns json
language plpgsql stable security definer set search_path = public as $$
declare uid uuid;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  select id into uid from public.profiles where lower(username) = lower(u) and role = 'rep';
  if uid is null then raise exception 'NOT_FOUND'; end if;
  return public._rep_dash(uid);
end $$;
grant execute on function public.rep_dashboard_as(text) to authenticated;

-- Aylık sıralama ödülü
update public.site_settings set value = value || jsonb_build_object('prize', jsonb_build_object(
  'tr', 'Ayın 1. temsilcisine 100 jeton ve "Ayın temsilcisi" rozeti!',
  'en', 'The top rep of the month gets 100 tokens and the "Rep of the Month" badge!')) where key = 'reps';

-- Temsilci rehberinden Gold ifadeleri
update public.pages set body = jsonb_build_object(
  'tr', replace(replace(body ->> 'tr', ' Gold üyeliklerden de kazanırsın.', ' Jeton paketlerinden %50 komisyon kazanırsın.'), 'Gümüş ve Altın seviyeye', 'Gümüş ve Altın seviyeye'),
  'en', replace(body ->> 'en', ' You also earn from Gold memberships.', ' You earn 50% commission on token packs.'))
where slug = 'temsilci-rehberi';

-- Temsilcilere hoş geldin duyurusu
insert into public.rep_announcements (title, body) values (
  '{"tr":"KastSoft temsilci ailesine hoş geldin! 👋","en":"Welcome to the KastSoft rep team! 👋"}',
  '{"tr":"Panelindeki linki ve QR kodunu paylaşmaya başlayabilirsin. Ürünlerde %10, seviye atladıkça %15''e kadar komisyon; jeton paketlerinde ise %50 komisyon var. Açılışa özel jeton paketlerinde %50 indirim kampanyası başladı, tam paylaşım zamanı! Sorun olursa bana yaz. — ertekin","en":"Start sharing the link and QR code in your panel. You earn 10% on products (up to 15% as you level up) and 50% on token packs. The launch campaign with 50% off token packs has started, a perfect time to share! Message me if you need anything. — ertekin"}');

-- Yöneticinin doğrulama başvurusunu onayla
update public.verify_requests set status = 'approved'
where status = 'pending' and user_id in (select id from public.profiles where role = 'admin');

-- ─── Misafir oyuncu: üye olmadan botlara karşı oyun (Supabase anonim giriş) ───
alter table public.profiles add column if not exists is_guest boolean not null default false;

create or replace function public.is_guest() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_guest from public.profiles where id = auth.uid()), false)
$$;
grant execute on function public.is_guest() to authenticated;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  bd date := nullif(m ->> 'birth_date', '')::date;
  uname text := lower(regexp_replace(coalesce(m ->> 'username', ''), '[^a-zA-Z0-9_.]', '', 'g'));
  chosen boolean := true;
begin
  if coalesce(new.is_anonymous, false) then
    insert into public.profiles (id, username, display_name, role, username_chosen, is_guest)
    values (new.id, public._rand_username(), null, 'user', true, true);
    return new;
  end if;
  if bd is not null and not public.is_adult(bd) then
    raise exception 'UNDER_18';
  end if;
  if uname !~ '^[a-z][a-z0-9_.]{2,19}$' or exists (select 1 from public.profiles where lower(username) = uname)
     or exists (select 1 from public.username_history where lower(old) = uname) then
    uname := public._rand_username(); chosen := false;
  end if;
  insert into public.profiles (id, username, display_name, birth_date, role, username_chosen)
  values (new.id, uname, null, bd,
    case when exists (select 1 from public.admin_emails a where lower(a.email) = lower(new.email)) then 'admin' else 'user' end, chosen);
  return new;
end $$;

-- Üye sayılarında, kullanıcı listesinde ve skor tablosunda misafirler sayılmaz
create or replace view public.members as select * from public.profiles where not is_guest;
revoke all on public.members from anon, authenticated;

do $$
declare f text; d text;
begin
  foreach f in array array['public.admin_stats()', 'public.growth_stats()', 'public.admin_users()'] loop
    d := pg_get_functiondef(f::regprocedure);
    execute replace(d, 'from public.profiles', 'from public.members');
  end loop;
  -- oyun: misafir sadece kendi özel (bot) odasını açabilir, sadece kendi odasına dönebilir
  d := pg_get_functiondef('public.game_create(text,boolean,jsonb)'::regprocedure);
  if position('is_guest' in d) = 0 then
    execute replace(d, 'if not public.can_social() then', 'if not (public.can_social() or (public.is_guest() and priv)) then');
  end if;
  d := pg_get_functiondef('public.game_join(uuid)'::regprocedure);
  if position('is_guest' in d) = 0 then
    execute replace(d, 'if not public.can_social() then', 'if not (public.can_social() or (public.is_guest() and exists (select 1 from public.game_players gp where gp.room_id = r and gp.user_id = auth.uid()))) then');
  end if;
  d := pg_get_functiondef('public.game_leaderboard(text,timestamptz,timestamptz,int,int)'::regprocedure);
  if position('is_guest' in d) = 0 then
    execute replace(d, 'where (g is null', 'where not exists (select 1 from public.profiles gq where gq.id = r.user_id and gq.is_guest) and (g is null');
  end if;
end $$;

-- 30 günden eski misafir hesapları temizlenir (oyun açılırken arada bir)
create or replace function public.guest_cleanup() returns void
language plpgsql security definer set search_path = public, auth as $$
begin
  delete from auth.users where is_anonymous and coalesce(last_sign_in_at, created_at) < now() - interval '30 days';
exception when others then null;
end $$;
revoke all on function public.guest_cleanup() from public, anon, authenticated;
create or replace function public.game_cleanup() returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from public.game_rooms where (status = 'waiting' and updated_at < now() - interval '2 hours')
    or (status = 'playing' and updated_at < now() - interval '1 day') or (status = 'finished' and updated_at < now() - interval '3 days');
  if random() < 0.02 then perform public.guest_cleanup(); end if;
end $$;
grant execute on function public.game_cleanup() to authenticated;

-- ─── Açılış kampanyası: jeton paketlerinde %50, 1 ay ───────────────────────────
insert into public.coupons (code, note, percent, product_slugs, ends_at, active, show_on_site)
values ('ACILIS50', 'Açılış kampanyası: jeton paketlerinde %50', 50, '{jeton}', '2027-01-14 20:59:59+00', true, true)
on conflict (code) do nothing;
insert into public.campaigns (title, text, badge, link, starts_at, ends_at, active, sort)
select '{"tr":"Açılışa özel: jeton paketlerinde %50 indirim","en":"Launch special: 50% off token packs"}',
  '{"tr":"Tüm jeton paketleri yarı fiyatına. İndirim ödeme sayfasında kendiliğinden uygulanır.","en":"All token packs at half price. The discount is applied automatically at checkout."}',
  '%50', '~/{lang}/account/#tokens', now(), '2027-01-14 20:59:59+00', true, 1
where not exists (select 1 from public.campaigns where badge = '%50' and link = '~/{lang}/account/#tokens');

-- ─── İlk blog yazıları ─────────────────────────────────────────────────────
insert into public.blog_posts (slug, title, summary, body, tags, product_slugs, published, published_at) values
('kastsoft-acildi',
 '{"tr":"KastSoft açıldı: neler var, nasıl kullanılır?","en":"KastSoft is open: what is here and how to use it"}',
 '{"tr":"Kendi yazdığım uygulamalar, tarayıcıda oyunlar, topluluk ve jetonlar tek bir yerde. Kısa bir tur.","en":"My own apps, browser games, a community and tokens in one place. A quick tour."}',
 $j${"tr":"KastSoft, kendi elimle yazdığım yazılımları tanıttığım ve sattığım yer. Ama sadece bir mağaza değil; aynı zamanda oyun oynayıp yeni insanlarla tanışabileceğin bir topluluk.\n\n## Ürünler\nMasaüstü, mobil ve web uygulamalarının hepsi **Ürünler** sayfasında. Birçoğunun ücretsiz sürümü ya da demosu var, önce dene, beğenirsen al. Ödemeler Gumroad üzerinden yapılır; kart bilgin bizde tutulmaz. Satın aldıkların **Hesabım > Kütüphanem** bölümünde durur.\n\n## Oyunlar\nOkey, batak, tavla ve satranç tarayıcıda, indirmeden oynanır. Üye olmadan botlara karşı hemen başlayabilirsin; arkadaşlarınla ya da rastgele rakiplerle oynamak için ücretsiz hesap açman yeterli.\n\n## Topluluk ve Tanış\nGönderi paylaş, gruplara katıl, mesajlaş. **Tanış** bölümü aynı oyunları ve uygulamaları sevenleri eşleştirir ve bir uyum skoru gösterir. Topluluk 18 yaş ve üzeri içindir.\n\n## Jetonlar\nJetonla arkadaşlarına hediye gönderebilir, profilini öne çıkarabilirsin. Açılışa özel olarak tüm jeton paketleri bir ay boyunca **%50 indirimli**.\n\n## Temsilci ol\nSevdiğin ürünleri çevrene önerip her satıştan komisyon kazanabilirsin. Ayrıntılar **Temsilci ol** sayfasında.\n\nAklına takılan bir şey ya da ürün fikrin varsa **İstek kutusu**na yaz; en çok oy alan fikirler yapılır.","en":"KastSoft is where I present and sell the software I build myself. It is not just a store, though; it is also a community where you can play games and meet new people.\n\n## Products\nAll desktop, mobile and web apps are on the **Products** page. Many have a free version or a demo, so try first and buy if you like it. Payments go through Gumroad; we never store your card details. Everything you buy stays in **My account > My library**.\n\n## Games\nOkey, batak, backgammon and chess run right in your browser, no download. You can start against bots instantly without an account; to play with friends or random opponents, a free account is all you need.\n\n## Community and Meet\nShare posts, join groups, send messages. The **Meet** section matches people who like the same games and apps and shows a match score. The community is for adults (18+) only.\n\n## Tokens\nWith tokens you can send gifts to friends and boost your profile. As a launch special, all token packs are **50% off** for one month.\n\n## Become a rep\nRecommend the products you like and earn commission on every sale. Details are on the **Become a rep** page.\n\nGot a question or a product idea? Write it in the **Idea box**; the most voted ideas get built."}$j$::jsonb,
 '{duyuru}', '{}', true, now()),
('tarayicida-okey-batak-tavla',
 '{"tr":"Tarayıcıda okey, batak, tavla ve satranç: indirmeden oyna","en":"Okey, batak, backgammon and chess in your browser"}',
 '{"tr":"Üye olmadan botlara karşı hemen başla, arkadaşlarını davet et, skor tablosunda yüksel.","en":"Start against bots right away without an account, invite friends and climb the leaderboard."}',
 $j${"tr":"KastSoft'taki oyunlar telefonda da bilgisayarda da tarayıcıda çalışır. Uygulama indirmen gerekmez.\n\n## Hangi oyunlar var?\n- **Okey:** 4 kişilik, 101 taşla klasik okey.\n- **Batak:** 4 kişilik ihaleli batak; ihaleyi al, kozu seç, eli topla.\n- **Tavla:** 2 kişilik; zarlar sunucuda atılır, kimse hile yapamaz.\n- **Satranç:** 2 kişilik klasik satranç.\n\n## Nasıl oynanır?\n1. **Oyunlar** sayfasına gir.\n2. Hemen denemek için **Botlara karşı** düğmesine bas; üye olman gerekmez.\n3. Arkadaşlarınla oynamak için **Arkadaşlarla** düğmesine bas ve oda linkini paylaş.\n4. Rastgele rakip için **Hızlı oyna** seç. Masa dolmazsa boş yerlere botlar oturur.\n\n## İpuçları\n- Telefonda oyunu yan çevir ve tam ekran düğmesine bas; kartlar ve taşlar daha rahat görünür.\n- Sıra sana gelince ekran parlar ve telefon titrer, kaçırmazsın.\n- Hamle süresi dolarsa senin yerine bot oynar; oyun kimseyi bekletmez.\n\nKazandıkça skor tablosunda yükselirsin. Dönemsel turnuvaları da Oyunlar sayfasından takip edebilirsin.","en":"The games on KastSoft run in your browser on both phone and computer. No app to download.\n\n## Which games?\n- **Okey:** 4 players, classic okey with 101 tiles.\n- **Batak:** 4 players, bidding batak; win the bid, pick trumps, take the tricks.\n- **Backgammon:** 2 players; dice are rolled on the server, so nobody can cheat.\n- **Chess:** 2 players, classic chess.\n\n## How to play\n1. Open the **Games** page.\n2. To try right away, press **Against bots**; no account needed.\n3. To play with friends, press **With friends** and share the room link.\n4. For a random opponent, choose **Quick play**. If the table does not fill, bots take the empty seats.\n\n## Tips\n- On a phone, turn it sideways and press the full-screen button; cards and tiles are easier to see.\n- When it is your turn the screen glows and the phone vibrates, so you will not miss it.\n- If your move time runs out, a bot plays for you; the game never stalls.\n\nWin games to climb the leaderboard. You can also follow seasonal tournaments on the Games page."}$j$::jsonb,
 '{oyun}', '{}', true, now() - interval '1 minute'),
('adisyon-restoran-kafe-programi',
 '{"tr":"Restoran ve kafeler için Adisyon: garson, mutfak ve kasa tek programda","en":"Adisyon for restaurants and cafes: waiters, kitchen and till in one program"}',
 '{"tr":"Aylık ücret yok, internet kesilse de çalışır. Adisyon neler yapıyor, kimler için uygun?","en":"No monthly fee, works even when the internet is down. What Adisyon does and who it is for."}',
 $j${"tr":"Adisyon, restoran, kafe ve barlar için yazdığım bir Windows programı. Dükkândaki bir bilgisayara kurulur; garsonlar tablet ya da telefondan, mutfak kendi ekranından, kasa da bilgisayardan aynı anda çalışır.\n\n## Neler yapıyor?\n- Salon ekranı, masa taşıma ve birleştirme\n- Sipariş seçenekleri, mutfağa not ve servis sırası\n- Mutfak ekranı ve istasyonlara ayrı fiş\n- Nakit, kart, yemek kartı ve cari; hesap bölme ve bahşiş\n- Kaçak koruması: iptal ve ikram için müdür onayı\n- Patron paneli ve gün sonu raporu\n- 5 dilli QR menü, paket servis, stok ve reçete, rezervasyon\n- Personel, vardiya, müşteri sadakati ve termal yazıcı desteği\n\n## Neden farklı?\nİnternet kesilse de çalışır; veriler dükkânda kalır ve her gün otomatik yedeklenir. Fiyatı yıllık 100 $, güncellemeler ve destek dahil; aylık ücret yok.\n\n## Bilmen gereken\nMali fiş ve e-Adisyon için yazar kasanı ya da GİB onaylı entegratörünü kullanmaya devam etmelisin. Adisyon, işletmenin günlük işini kolaylaştırır.\n\nAşağıdaki ürün kartından ayrıntılara bakabilirsin.","en":"Adisyon is a Windows program I built for restaurants, cafes and bars. It is installed on one computer in the venue; waiters work from tablets or phones, the kitchen from its own screen and the till from the computer, all at the same time.\n\n## What it does\n- Floor plan, moving and merging tables\n- Order options, kitchen notes and course order\n- Kitchen display and separate tickets per station\n- Cash, card, meal cards and accounts; split bills and tips\n- Leak protection: manager approval for voids and comps\n- Owner dashboard and end-of-day report\n- QR menu in 5 languages, takeaway, stock and recipes, reservations\n- Staff, shifts, customer loyalty and thermal printer support\n\n## Why it is different\nIt keeps working when the internet is down; data stays in the venue and is backed up automatically every day. It costs $100 a year with updates and support included; no monthly fee.\n\n## Good to know\nIn Turkey you still need your cash register or a GİB-approved integrator for fiscal receipts and e-Adisyon. Adisyon makes the daily work of the business easier.\n\nSee the product card below for details."}$j$::jsonb,
 '{urun,restoran}', '{adisyon}', true, now() - interval '2 minutes')
on conflict (slug) do nothing;
