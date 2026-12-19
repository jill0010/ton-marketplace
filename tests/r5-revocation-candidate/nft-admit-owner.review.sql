-- Disposable CI only. Internal NFT admission owner does not own evidence tables.
begin;
create role r5_nft_admit_owner nologin nosuperuser nocreatedb nocreaterole noinherit noreplication nobypassrls;
grant usage on schema r5_listing_review,v4_channel_admin_private to r5_nft_admit_owner;
grant execute on function v4_channel_admin_private.r5_auth_session_live(uuid,uuid) to r5_nft_admit_owner;
grant select on r5_listing_review.proofs,r5_listing_review.observations to r5_nft_admit_owner;
grant update(consumed_at) on r5_listing_review.proofs,r5_listing_review.observations to r5_nft_admit_owner;
grant insert on r5_listing_review.admissions to r5_nft_admit_owner;
create policy r5_nft_proof_read on r5_listing_review.proofs for select to r5_nft_admit_owner using(true);
create policy r5_nft_obs_read on r5_listing_review.observations for select to r5_nft_admit_owner using(true);
create policy r5_nft_proof_consume on r5_listing_review.proofs for update to r5_nft_admit_owner using(consumed_at is null) with check(consumed_at is not null);
create policy r5_nft_obs_consume on r5_listing_review.observations for update to r5_nft_admit_owner using(consumed_at is null) with check(consumed_at is not null);
create policy r5_nft_admission_insert on r5_listing_review.admissions for insert to r5_nft_admit_owner with check(true);
alter function r5_listing_review.admit(uuid,uuid,uuid,uuid,uuid,integer,text,text,text,text,numeric,text) owner to r5_nft_admit_owner;
commit;
