-- Disposable integration test. The real root RPC is separately tested with actual
-- wallet session/receipt fixtures; here this stub exercises the channel boundary.
begin;
create function public.v4_ops_legacy_root_access(p_sensitive boolean) returns boolean language sql stable as $f$
 select auth.uid()='0744f173-3f36-438f-b265-9cb3be95ad78'::uuid
 and coalesce(auth.jwt()->>'fixture_root','')='yes'
 and (not p_sensitive or coalesce(auth.jwt()->>'fixture_signed','')='yes')
$f$;
revoke all on function public.v4_ops_legacy_root_access(boolean) from public,anon,service_role;
grant execute on function public.v4_ops_legacy_root_access(boolean) to authenticated;
commit;
