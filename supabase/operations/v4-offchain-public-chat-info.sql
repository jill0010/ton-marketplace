-- Optional public display cache, separate from listing/ownership/settlement state.
begin;
create table if not exists public.v4_offchain_public_chat_info (
 chat_id text primary key references public.v4_offchain_channels(chat_id) on delete cascade,
 username text not null check (username ~ '^[A-Za-z0-9_]{1,32}$'),
 chat_type text not null check (chat_type in ('channel','supergroup')),
 avatar_data text check (avatar_data is null or (length(avatar_data)<=87410 and avatar_data ~ '^data:image/jpeg;base64,[A-Za-z0-9+/]+={0,2}$')),
 member_count bigint check (member_count>=0 and member_count<=9007199254740991),
 description text check (length(description)<=1024),
 fetched_at timestamptz not null default now()
);
alter table public.v4_offchain_public_chat_info enable row level security;
revoke all on public.v4_offchain_public_chat_info from public,anon,authenticated;
grant select,insert,update,delete on public.v4_offchain_public_chat_info to service_role;
commit;
