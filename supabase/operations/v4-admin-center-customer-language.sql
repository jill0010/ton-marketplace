BEGIN;
-- Presentation preference only. No wallet, customer identity, notification, or payment authorization.
CREATE TABLE v4_ops_private.customer_bot_languages(
 telegram_id text PRIMARY KEY CHECK(telegram_id ~ '^[1-9][0-9]{0,19}$'),
 language text NOT NULL CHECK(language IN ('en','zh','zh-TW','ru','es','ja','fr','ar')),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE v4_ops_private.customer_bot_languages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON v4_ops_private.customer_bot_languages FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.v4_ops_customer_bot_language(p_id text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $fn$
 SELECT language FROM v4_ops_private.customer_bot_languages WHERE telegram_id=p_id
$fn$;
CREATE FUNCTION public.v4_ops_customer_bot_language_set(p_id text,p_language text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 IF p_id IS NULL OR p_id !~ '^[1-9][0-9]{0,19}$' OR p_language IS NULL OR p_language NOT IN ('en','zh','zh-TW','ru','es','ja','fr','ar') THEN RAISE EXCEPTION 'INVALID_CUSTOMER_LANGUAGE'; END IF;
 INSERT INTO v4_ops_private.customer_bot_languages(telegram_id,language) VALUES(p_id,p_language)
 ON CONFLICT(telegram_id) DO UPDATE SET language=excluded.language,updated_at=clock_timestamp();
 RETURN p_language;
END $fn$;
REVOKE ALL ON FUNCTION public.v4_ops_customer_bot_language(text),public.v4_ops_customer_bot_language_set(text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_customer_bot_language(text),public.v4_ops_customer_bot_language_set(text,text) TO service_role;
-- Extend existing versioned Bot Center template, keeping legacy releases valid.
CREATE OR REPLACE FUNCTION v4_ops_private.valid_bot_template(p_kind text,p jsonb) RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $fn$
DECLARE k text;v text;
BEGIN
 IF jsonb_typeof(p) IS DISTINCT FROM 'object' THEN RETURN false;END IF;
 IF p_kind='internal' THEN
 IF (SELECT count(*) FROM jsonb_object_keys(p))<>4 OR NOT(p ?& ARRAY['urgent_en','urgent_zh','assignment_en','assignment_zh']) THEN RETURN false;END IF;
 ELSIF p_kind='customer' THEN
 IF NOT(p ?& ARRAY['welcome_en','welcome_zh']) OR EXISTS(SELECT 1 FROM jsonb_object_keys(p) AS keys(key) WHERE key NOT IN ('welcome_en','welcome_zh','slogan_en','slogan_zh','slogan_zh-TW','slogan_ru','slogan_es','slogan_ja','slogan_fr','slogan_ar')) THEN RETURN false;END IF;
 ELSE RETURN false;END IF;
 FOR k,v IN SELECT key,value FROM jsonb_each_text(p) LOOP
 IF jsonb_typeof(p->k) IS DISTINCT FROM 'string' OR v IS NULL OR length(btrim(v)) NOT BETWEEN 5 AND 160 OR v ~ '[[:cntrl:]<>@{}]' OR v ~* '(https?://|www\.|[.][a-z]{2,})' OR v ~ U&'[\202A-\202E\2066-\2069]' THEN RETURN false;END IF;
 IF k NOT LIKE 'slogan_%' AND (length(btrim(v))<10 OR position('Freegment' IN v)=0 OR v ~ '[0-9]') THEN RETURN false;END IF;
 END LOOP;RETURN true;
END $fn$;
-- Add fields only to the draft, preserving the published version and any existing edits.
UPDATE v4_ops_private.bot_template_state SET draft='{"slogan_en":"Your Assets. Your Freedom.","slogan_zh":"您的资产，您的自由。","slogan_zh-TW":"您的資產，您的自由。","slogan_ru":"Ваши активы. Ваша свобода.","slogan_es":"Tus activos. Tu libertad.","slogan_ja":"あなたの資産。あなたの自由。","slogan_fr":"Vos actifs. Votre liberté.","slogan_ar":"أصولك. حريتك."}'::jsonb||draft,revision=revision+1 WHERE kind='customer';
CREATE FUNCTION public.v4_ops_customer_bot_slogans() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $fn$
 SELECT coalesce((SELECT jsonb_object_agg(k,v) FROM v4_ops_private.bot_template_state s JOIN v4_ops_private.bot_template_releases r ON r.kind=s.kind AND r.version=s.version CROSS JOIN LATERAL jsonb_each(r.config) AS x(k,v) WHERE s.kind='customer' AND k LIKE 'slogan_%'),'{}'::jsonb)
$fn$;
REVOKE ALL ON FUNCTION public.v4_ops_customer_bot_slogans() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_customer_bot_slogans() TO service_role;
COMMIT;
