BEGIN;
-- Extend the existing audited template release, retaining prior valid versions and authorization.
CREATE OR REPLACE FUNCTION v4_ops_private.valid_bot_template(p_kind text,p jsonb) RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $fn$
DECLARE k text;v text;lang text;action text;names text[];ordering text[];default_value text;
 defaults constant jsonb:=$defaults${
  "en": {
    "lookup": "NFT Lookup",
    "market": "Market Updates",
    "subscriptions": "My Subscriptions",
    "invite": "Invite & Earn",
    "support": "Support",
    "language": "Language",
    "exit": "Exit Lookup",
    "menu": "Main Menu"
  },
  "zh": {
    "lookup": "NFT 查询",
    "market": "市场动态",
    "subscriptions": "我的订阅",
    "invite": "邀请推广",
    "support": "客户服务",
    "language": "语言设置",
    "exit": "退出查询",
    "menu": "主菜单"
  },
  "zh-TW": {
    "lookup": "NFT 查詢",
    "market": "市場動態",
    "subscriptions": "我的訂閱",
    "invite": "邀請推廣",
    "support": "客戶服務",
    "language": "語言設定",
    "exit": "退出查詢",
    "menu": "主選單"
  },
  "ru": {
    "lookup": "Поиск NFT",
    "market": "Новости рынка",
    "subscriptions": "Мои подписки",
    "invite": "Пригласить и заработать",
    "support": "Поддержка",
    "language": "Язык",
    "exit": "Выйти из поиска",
    "menu": "Главное меню"
  },
  "es": {
    "lookup": "Buscar NFT",
    "market": "Novedades del mercado",
    "subscriptions": "Mis suscripciones",
    "invite": "Invitar y ganar",
    "support": "Soporte",
    "language": "Idioma",
    "exit": "Salir de la búsqueda",
    "menu": "Menú principal"
  },
  "ja": {
    "lookup": "NFT 検索",
    "market": "市場情報",
    "subscriptions": "購読一覧",
    "invite": "招待して稼ぐ",
    "support": "サポート",
    "language": "言語設定",
    "exit": "検索を終了",
    "menu": "メインメニュー"
  },
  "fr": {
    "lookup": "Recherche NFT",
    "market": "Actualités du marché",
    "subscriptions": "Mes abonnements",
    "invite": "Inviter et gagner",
    "support": "Assistance",
    "language": "Langue",
    "exit": "Quitter la recherche",
    "menu": "Menu principal"
  },
  "ar": {
    "lookup": "بحث NFT",
    "market": "أخبار السوق",
    "subscriptions": "اشتراكاتي",
    "invite": "ادعُ واربح",
    "support": "الدعم",
    "language": "اللغة",
    "exit": "إنهاء البحث",
    "menu": "القائمة الرئيسية"
  }
}$defaults$::jsonb;
 actions constant text[]:=ARRAY['lookup','market','subscriptions','invite','support','language'];
BEGIN
 IF jsonb_typeof(p) IS DISTINCT FROM 'object' THEN RETURN false;END IF;
 IF p_kind='internal' THEN
 IF (SELECT count(*) FROM jsonb_object_keys(p))<>4 OR NOT(p ?& ARRAY['urgent_en','urgent_zh','assignment_en','assignment_zh']) THEN RETURN false;END IF;
 ELSIF p_kind='customer' THEN
 IF NOT(p ?& ARRAY['welcome_en','welcome_zh']) OR EXISTS(SELECT 1 FROM jsonb_object_keys(p) AS keys(key) WHERE key NOT IN ('welcome_en','welcome_zh','slogan_en','slogan_zh','slogan_zh-TW','slogan_ru','slogan_es','slogan_ja','slogan_fr','slogan_ar','menu_order') AND key !~ '^menu_(lookup|market|subscriptions|invite|support|language)_(en|zh|zh-TW|ru|es|ja|fr|ar)$') THEN RETURN false;END IF;
 ELSE RETURN false;END IF;
 IF p_kind='customer' AND p ? 'menu_order' THEN
  IF jsonb_typeof(p->'menu_order') IS DISTINCT FROM 'string' THEN RETURN false;END IF;
  ordering:=string_to_array(p->>'menu_order',',');
  IF cardinality(ordering)<>6 OR NOT (ordering @> actions AND actions @> ordering) THEN RETURN false;END IF;
 END IF;
 FOR k,v IN SELECT key,value FROM jsonb_each_text(p) LOOP
 IF k='menu_order' AND p_kind='customer' THEN CONTINUE;END IF;
 IF p_kind='customer' AND k LIKE 'menu_%' THEN
  IF jsonb_typeof(p->k) IS DISTINCT FROM 'string' OR v IS NULL OR btrim(v)<>v OR length(v) NOT BETWEEN 1 AND 32
   OR v ~ '[[:cntrl:]<>@{}/]' OR v ~* '(www\.|[.][a-z]{2,})' OR v ~ U&'[\00AD\061C\200B-\200F\2028-\202E\2060-\206F\FEFF]' THEN RETURN false;END IF;
  CONTINUE;
 END IF;
 IF jsonb_typeof(p->k) IS DISTINCT FROM 'string' OR v IS NULL OR length(btrim(v)) NOT BETWEEN 5 AND 160 OR v ~ '[[:cntrl:]<>@{}]' OR v ~* '(https?://|www\.|[.][a-z]{2,})' OR v ~ U&'[\202A-\202E\2066-\2069]' THEN RETURN false;END IF;
 IF k NOT LIKE 'slogan_%' AND (length(btrim(v))<10 OR position('Freegment' IN v)=0 OR v ~ '[0-9]') THEN RETURN false;END IF;
 END LOOP;
 IF p_kind='customer' THEN
  FOR lang IN SELECT jsonb_object_keys(defaults) LOOP
   names:=ARRAY[]::text[];
   FOREACH action IN ARRAY actions LOOP
    default_value:=defaults->lang->>action;v:=coalesce(p->>('menu_'||action||'_'||lang),default_value);
    IF lower(v)=ANY(names) OR EXISTS(SELECT 1 FROM jsonb_each_text(defaults->lang) x WHERE x.key<>action AND lower(x.value)=lower(v)) THEN RETURN false;END IF;
    names:=array_append(names,lower(v));
   END LOOP;
  END LOOP;
 END IF;
 RETURN true;
END $fn$;
CREATE OR REPLACE FUNCTION public.v4_ops_customer_bot_slogans() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $fn$
 SELECT coalesce((SELECT jsonb_object_agg(k,v) FROM v4_ops_private.bot_template_state s JOIN v4_ops_private.bot_template_releases r ON r.kind=s.kind AND r.version=s.version CROSS JOIN LATERAL jsonb_each(r.config) AS x(k,v) WHERE s.kind='customer' AND (k LIKE 'slogan_%' OR k LIKE 'menu_%')),'{}'::jsonb)
$fn$;
REVOKE ALL ON FUNCTION public.v4_ops_customer_bot_slogans() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_customer_bot_slogans() TO service_role;
-- Constrained issue codes, no payment details or sensitive free-text stored by the Bot.
ALTER TABLE v4_ops_private.support_tickets ADD COLUMN issue text;
ALTER TABLE v4_ops_private.support_tickets ADD CONSTRAINT support_ticket_issue_check CHECK(issue IS NULL OR (
 (category='trade' AND issue IN ('order','delivery','refund','other')) OR
 (category='premium' AND issue IN ('payment','delivery','other')) OR
 (category='ads' AND issue IN ('deposit','review','display','other')) OR
 (category='account' AND issue IN ('login','identity','assets','other')) OR
 (category='other' AND issue='general')));
CREATE FUNCTION public.v4_ops_support_bot_v2(p_id text,p_category text,p_issue text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE result jsonb;prior uuid;
BEGIN
 IF p_id IS NULL OR p_id !~ '^[1-9][0-9]{0,19}$' THEN RETURN NULL;END IF;
 IF p_category IS NULL THEN IF p_issue IS NOT NULL THEN RETURN NULL;END IF;
 ELSIF p_issue IS NULL OR NOT (
  (p_category='trade' AND p_issue IN ('order','delivery','refund','other')) OR
  (p_category='premium' AND p_issue IN ('payment','delivery','other')) OR
  (p_category='ads' AND p_issue IN ('deposit','review','display','other')) OR
  (p_category='account' AND p_issue IN ('login','identity','assets','other')) OR
  (p_category='other' AND p_issue='general')) THEN RETURN NULL;END IF;
 PERFORM pg_advisory_xact_lock(481031);
 IF p_category IS NOT NULL THEN
  SELECT x.id INTO prior FROM v4_ops_private.support_tickets x JOIN v4_ops_private.tasks y ON y.id=x.task_id
  WHERE x.telegram_id=p_id AND y.state<>'reviewed' ORDER BY x.created_at DESC LIMIT 1 FOR UPDATE OF y;
 END IF;
 result:=public.v4_ops_support_bot(p_id,p_category);
 IF result IS NULL OR result->>'id' IS NULL THEN RETURN result;END IF;
 IF p_category IS NOT NULL AND prior IS NULL THEN
  UPDATE v4_ops_private.support_tickets SET issue=p_issue WHERE id=(result->>'id')::uuid AND telegram_id=p_id AND category=p_category AND issue IS NULL;
 END IF;
 RETURN result||jsonb_build_object('issue',(SELECT issue FROM v4_ops_private.support_tickets WHERE id=(result->>'id')::uuid AND telegram_id=p_id));
END $fn$;
REVOKE ALL ON FUNCTION public.v4_ops_support_bot_v2(text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_support_bot_v2(text,text,text) TO service_role;
CREATE OR REPLACE FUNCTION public.v4_ops_support_detail(p_task uuid,p_revision bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members; t v4_ops_private.tasks; x v4_ops_private.support_tickets;
BEGIN
 m:=v4_ops_private.member_for_session();
 SELECT * INTO t FROM v4_ops_private.tasks WHERE id=p_task;
 IF NOT FOUND OR t.module<>'support' OR t.state<>'claimed' OR t.assignee IS DISTINCT FROM m.wallet OR t.revision IS DISTINCT FROM p_revision OR (NOT m.is_root AND NOT ('support:read'=ANY(m.scopes))) THEN RAISE EXCEPTION 'SUPPORT_ACCESS_DENIED' USING ERRCODE='42501';END IF;
 SELECT * INTO STRICT x FROM v4_ops_private.support_tickets WHERE task_id=t.id;
 RETURN jsonb_build_object('id',x.id,'category',x.category,'issue',x.issue,'created_at',x.created_at);
END $fn$;

-- Only public, currently eligible Freegment asset mapping. No customer wallet or lookup history.
CREATE FUNCTION public.v4_ops_customer_nft_shortcuts(p_nft text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE f jsonb;a jsonb;
BEGIN
 IF p_nft IS NULL OR p_nft !~ '^0:[0-9a-f]{64}$' THEN RETURN NULL;END IF;
 f:=v4_ops_private.customer_watch_fixed(p_nft);a:=v4_ops_private.customer_watch_auction(p_nft);
 IF f IS NOT NULL AND a IS NOT NULL THEN RETURN NULL;END IF;
 IF f IS NOT NULL THEN RETURN jsonb_build_object('source','product','id',f->>'id');END IF;
 IF a IS NOT NULL THEN RETURN jsonb_build_object('source','auction','id',a->>'id');END IF;
 RETURN NULL;
END $fn$;
REVOKE ALL ON FUNCTION public.v4_ops_customer_nft_shortcuts(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_customer_nft_shortcuts(text) TO service_role;
COMMIT;
