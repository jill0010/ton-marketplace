BEGIN;
DO $test$ BEGIN
 IF NOT v4_ops_private.valid_bot_template('customer','{"welcome_en":"Welcome to Freegment","welcome_zh":"欢迎使用 Freegment","slogan_en":"Your Assets. Your Freedom."}') OR v4_ops_private.valid_bot_template('customer','{"welcome_en":"Welcome to Freegment","welcome_zh":"欢迎使用 Freegment","slogan_en":"https://evil.example/"}') THEN RAISE EXCEPTION 'template validation failed'; END IF;
 IF has_function_privilege('anon','public.v4_ops_customer_bot_language(text)','EXECUTE') OR has_function_privilege('authenticated','public.v4_ops_customer_bot_language_set(text,text)','EXECUTE') OR has_table_privilege('service_role','v4_ops_private.customer_bot_languages','SELECT') THEN RAISE EXCEPTION 'language preference exposed'; END IF;
END $test$;
SET LOCAL ROLE service_role;
DO $test$ BEGIN
 IF public.v4_ops_customer_bot_language('99999001') IS NOT NULL THEN RAISE EXCEPTION 'unexpected default'; END IF;
 IF public.v4_ops_customer_bot_language_set('99999001','ar') IS DISTINCT FROM 'ar' OR public.v4_ops_customer_bot_language_set('99999002','zh-TW') IS DISTINCT FROM 'zh-TW' THEN RAISE EXCEPTION 'save failed'; END IF;
 IF public.v4_ops_customer_bot_language('99999001') IS DISTINCT FROM 'ar' OR public.v4_ops_customer_bot_language('99999002') IS DISTINCT FROM 'zh-TW' THEN RAISE EXCEPTION 'isolation failed'; END IF;
 IF public.v4_ops_customer_bot_language_set('99999001','en') IS DISTINCT FROM 'en' OR public.v4_ops_customer_bot_language('99999002') IS DISTINCT FROM 'zh-TW' THEN RAISE EXCEPTION 'switch failed'; END IF;
 BEGIN
   PERFORM public.v4_ops_customer_bot_language_set('99999001','invalid');
   RAISE EXCEPTION 'accepted invalid locale' USING ERRCODE='ZX001';
 EXCEPTION WHEN raise_exception THEN
   IF SQLERRM <> 'INVALID_CUSTOMER_LANGUAGE' THEN RAISE; END IF;
 END;
END $test$;
RESET ROLE;
ROLLBACK;
