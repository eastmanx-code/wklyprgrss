-- 047: drawn signatures move to file storage (applied 2026-12-20).
--
-- close_nights.signature and verified_signature held base64 PNGs, 893 MB of a
-- 1.3 GB database. They now hold a pointer, 'storage:' and the object path in
-- the photos bucket. signature_moved marks a row whose signatures are all
-- pointers, so netlify/functions/move-signatures can find the rest without
-- reading the drawings.
alter table public.close_nights add column if not exists signature_moved boolean not null default false;
