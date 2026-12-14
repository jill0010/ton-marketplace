begin;
set local role service_role;
do $$ begin
 if has_function_privilege('authenticated','public.ads_set_delivery(uuid,uuid,text,integer,text)','EXECUTE') then raise exception 'Public delivery control';end if;
 if public.ads_delivery_metadata(array[]::uuid[],'en')<>'[]'::jsonb then raise exception 'Empty delivery metadata';end if;
 begin perform public.ads_set_delivery(gen_random_uuid(),gen_random_uuid(),'invalid',20,'fixture reason');raise exception 'Invalid pin accepted';exception when others then if sqlerrm<>'Invalid delivery policy' then raise;end if;end;
end $$;
rollback;