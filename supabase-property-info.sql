-- supabase-property-info.sql
-- The public property info page (lothq.com/info).
--
--   info_public       show this property in the lothq.com/info search.
--                     Off by default: a property only appears once LotHQ has
--                     checked its rules and contact details and switched it on.
--                     Its own link (lothq.com/info?p=<id>) works either way.
--   info_tow_contact  "Towed or booted?" text shown on its info page, e.g.
--                     "Lone Star Towing · (801) 555-0100 · 123 Main St, Provo".
--                     Empty: the page shows the enforcement company's name.
--
-- Safe to run more than once.

alter table public.properties add column if not exists info_public boolean not null default false;
alter table public.properties add column if not exists info_tow_contact text;
