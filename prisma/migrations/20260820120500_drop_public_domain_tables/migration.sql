-- As tabelas de domínio não moram mais no public: cada tenant tem as suas,
-- criadas a partir de prisma/tenant-migrations. Aqui elas são removidas do
-- public para o banco não ficar com tabelas mortas.
--
-- SEGURANÇA: só derruba se TODAS estiverem vazias (instalação nova ou nunca
-- usada). Tendo qualquer linha, nada é tocado — os dados são levados para o
-- schema do tenant pelo MIGRATE_TO_TENANT.sql, que faz o move e deixa o
-- public limpo do mesmo jeito.
DO $$
DECLARE
  v_tables TEXT[] := ARRAY[
    'alert_logs',
    'limits',
    'room_telegram_contacts',
    'telegram_contacts',
    'sensor_readings_summary',
    'sensor_readings',
    'sensors',
    'rooms',
    'retention_schedule',
    'configurations'
  ];

  v_table TEXT;
  v_rows  BIGINT;
  v_total BIGINT := 0;
BEGIN
  FOREACH v_table IN ARRAY v_tables LOOP
    IF to_regclass('public.' || quote_ident(v_table)) IS NOT NULL THEN
      EXECUTE format('SELECT count(*) FROM public.%I', v_table) INTO v_rows;
      v_total := v_total + v_rows;
    END IF;
  END LOOP;

  IF v_total > 0 THEN
    RAISE NOTICE
      'Tabelas de domínio no public têm % linha(s): nada foi removido. Rode MIGRATE_TO_TENANT.sql para levar os dados ao schema do tenant.',
      v_total;
    RETURN;
  END IF;

  FOREACH v_table IN ARRAY v_tables LOOP
    EXECUTE format('DROP TABLE IF EXISTS public.%I CASCADE', v_table);
  END LOOP;
END $$;
