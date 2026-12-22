"""Run the exact manual history SELECT against synthetic rows in the existing CI DB."""
import os
import re
import subprocess
from pathlib import Path

if [os.getenv(k) for k in ("PGHOST","PGDATABASE","PGUSER","PGPORT")] != ["127.0.0.1","w04_draft_test","postgres","5432"] or any(os.getenv(k) for k in ("PGHOSTADDR","PGSERVICE","PGSERVICEFILE")):
    raise SystemExit("Refusing non-fixture database")

source=Path("supabase/functions/_shared/w08-manual-history.ts").read_text()
query,=re.findall(r"await query\(`(SELECT [^`]+)`",source)
if ";" in query or "${" in query:
    raise AssertionError("Expected one parameterized query")

setup="""
BEGIN;
CREATE TABLE public.manual_product_orders(
  id uuid PRIMARY KEY,product_id uuid,amount numeric,currency text,status text,
  buyer_user_id uuid,buyer_wallet_raw text,created_at timestamptz,expires_at timestamptz
);
INSERT INTO public.manual_product_orders
SELECT md5(i::text)::uuid,md5('asset')::uuid,9007199.254740993,'TON',
  CASE i WHEN 1 THEN 'delivery_pending' WHEN 2 THEN 'awaiting_payment'
  WHEN 3 THEN 'refunded' ELSE 'delivered' END,
  md5(CASE WHEN i=4 THEN 'other' ELSE 'buyer' END)::uuid,
  '0:'||repeat(CASE WHEN i=5 THEN 'b' ELSE 'a' END,64),
  now()-i*interval '1 minute',now()-interval '1 second'
FROM generate_series(1,5) i;
"""
verify="""
DO $$
DECLARE r jsonb; got jsonb;
BEGIN
 SELECT jsonb_agg(item ORDER BY (item->>'createdAt')::bigint DESC) INTO got
 FROM pg_temp.manual_read(md5('buyer')::uuid,'0:'||repeat('a',64),NULL);
 IF jsonb_array_length(got) IS DISTINCT FROM 3 OR got->0->>'state' IS DISTINCT FROM 'paid'
   OR got->1->>'state' IS DISTINCT FROM 'review' OR got->2->>'state' IS DISTINCT FROM 'refunded'
   OR got->0->>'grossNano' IS DISTINCT FROM '9007199254740993'
   OR got->0->>'currency' IS DISTINCT FROM 'TON' OR got->0->'version' IS DISTINCT FROM 'null'::jsonb
 THEN RAISE EXCEPTION 'manual snapshot mismatch'; END IF;
 SELECT item INTO STRICT r FROM pg_temp.manual_read(md5('buyer')::uuid,'0:'||repeat('a',64),md5('2')::uuid);
 IF r IS DISTINCT FROM got->1 OR EXISTS(
   SELECT FROM pg_temp.manual_read(md5('buyer')::uuid,'0:'||repeat('a',64),md5('4')::uuid)
 ) THEN RAISE EXCEPTION 'manual detail isolation'; END IF;
END $$;
ROLLBACK;
"""
wrapper="CREATE FUNCTION pg_temp.manual_read(uuid,text,uuid) RETURNS TABLE(item jsonb) LANGUAGE sql STABLE AS $fn$ "+query+" $fn$;"
subprocess.run(["psql","-Xq","-v","ON_ERROR_STOP=1"],input=setup+wrapper+verify,
               text=True,check=True,timeout=15)
print("PASS W08 legacy order SQL: same wallet and buyer, exact amount and currency, original history only")
