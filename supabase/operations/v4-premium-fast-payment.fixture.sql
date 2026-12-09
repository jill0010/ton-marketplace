-- Disposable CI only: minimal existing Premium schema, real invoice and promotion SQL loaded next.
create role anon;
create role authenticated;
create role service_role bypassrls;
create schema auth;
create table auth.users(id uuid primary key);
create table public.premium_orders(
 id uuid primary key,order_no text,user_id uuid,buyer_wallet text,recipient_username text,plan_id text,plan_name text,market_usd numeric,usd_amount numeric,gram_usd_rate numeric,gram_amount numeric,payment_address text,payment_method text,status text,created_at timestamptz,expires_at timestamptz,paid_at timestamptz,updated_at timestamptz
);
create table public.premium_payments(
 order_id uuid unique references public.premium_orders(id),network text,tx_hash text unique,sender_wallet text,receiver_wallet text,jetton_master text,amount numeric,chain_status text,admin_confirmed boolean,chain_timestamp timestamptz
);
create table public.premium_order_logs(order_id uuid,actor_id uuid,action text,old_status text,new_status text,note text);
create table public.v4_premium_refunds(order_id uuid,state text);
