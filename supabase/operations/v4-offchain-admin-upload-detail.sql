begin;
-- Exact read-only public projection of the latest admitted manual publication.
-- No customer chat ID, identity, audit timestamp or checkout permission.
create function public.v4_offchain_manual_detail(p_username text)
returns jsonb language sql stable security definer set search_path='' as $fn$
 select coalesce(jsonb_agg(jsonb_build_object(
  'source','manual','username',i.username,'chat_type',i.asset_type,
  'price_nano',m.price_nano::text,'reserved',false,'ownership_verified',m.ownership_confirmed
  )),'[]'::jsonb)
 from v4_channel_admin_private.asset_intake i
 cross join lateral(select a.price_nano,a.ownership_confirmed
   from v4_channel_admin_private.asset_manual_publication a
   where a.intake_id=i.id order by a.version desc limit 1)m
 where p_username ~ '^[a-z0-9_]{1,32}$' and i.username=p_username
  and i.withdrawn_at is null and not v4_channel_admin_private.manual_publication_conflict(i.username)
$fn$;
revoke all on function public.v4_offchain_manual_detail(text) from public,anon,authenticated,service_role;
grant execute on function public.v4_offchain_manual_detail(text) to service_role;
commit;
