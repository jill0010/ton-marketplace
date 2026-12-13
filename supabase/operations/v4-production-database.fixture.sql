-- Disposable CI stand-ins for existing production auth and business tables.
CREATE SCHEMA auth;
CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid NOT NULL);
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $fixture$ SELECT current_setting('request.jwt.claims',true)::jsonb $fixture$;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $fixture$ SELECT (auth.jwt()->>'sub')::uuid $fixture$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $fixture$ SELECT current_user::text $fixture$;
CREATE TABLE public.products(id uuid PRIMARY KEY,price numeric,status text,delivery_mode text,listing_kind text,currency text,nft_item_address text,product_metadata jsonb,marketplace_contract_address text,marketplace_product_id numeric(20,0));
GRANT SELECT,INSERT,UPDATE ON public.products TO authenticated;
GRANT SELECT ON public.products TO service_role;
CREATE TABLE public.marketplace_v3_mainnet_purchase_intents(id uuid PRIMARY KEY);
CREATE TABLE public.premium_orders(id uuid PRIMARY KEY,status text,recipient_username text,plan_name text,payment_method text);
CREATE TABLE public.premium_payments(order_id uuid,chain_status text,admin_confirmed boolean);
CREATE TABLE public.v4_premium_refunds(order_id uuid,state text);
CREATE TABLE public.v4_premium_stablecoin_invoices(id uuid);
CREATE FUNCTION public.v4_premium_has_verified_receipt(uuid) RETURNS boolean LANGUAGE sql AS $fixture$ SELECT false $fixture$;
CREATE TABLE public.manual_product_orders(id uuid PRIMARY KEY,status text);
CREATE TABLE public.ads_campaigns(id uuid PRIMARY KEY,status text,moderation_due_at timestamptz,moderation_version integer,moderation_local text,title text,description text,target_url text);
CREATE TABLE public.ads_appeals(id uuid PRIMARY KEY,state text);
CREATE TABLE public.ads_account_penalty_appeals(id uuid PRIMARY KEY,state text);
CREATE FUNCTION public.ads_review_campaign(uuid,uuid,text) RETURNS void LANGUAGE sql AS $fixture$ UPDATE public.ads_campaigns SET status=$3 WHERE id=$2 $fixture$;
CREATE FUNCTION public.get_current_ton_wallet_identity(uuid) RETURNS TABLE(wallet_address text,network text,verified_at timestamptz,proof_expires_at timestamptz) LANGUAGE sql STABLE AS $fixture$ SELECT NULL::text,NULL::text,NULL::timestamptz,NULL::timestamptz WHERE false $fixture$;
-- Existing legacy listing must survive install unchanged despite no fresh rate.
INSERT INTO public.products(id,price,status,delivery_mode,listing_kind,currency,product_metadata) VALUES('20000000-0000-0000-0000-000000000001',1,'listed','manual','fixed_price','TON','{}');
