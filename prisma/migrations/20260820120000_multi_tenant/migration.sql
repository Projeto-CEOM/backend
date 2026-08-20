-- Multi-tenant: cria a tabela de tenants e amarra cada usuário a um tenant.
--
-- Se o banco já tem usuários (instalação existente), a migration cria o tenant
-- legado com o slug abaixo e move todos os usuários para ele, derivando o
-- `account` da parte local do e-mail (joao@x.com -> joao@ceom). Em banco novo,
-- nada é criado — o tenant nasce pelo `npm run seed:bootstrap`.
--
-- ATENÇÃO: se quiser outro slug para o tenant legado, troque 'ceom' aqui E no
-- MIGRATE_TO_TENANT.sql antes de rodar qualquer um dos dois.

-- CreateTable
CREATE TABLE "tenants" (
    "id" BIGSERIAL NOT NULL,
    "schema" VARCHAR(63) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "api_key" VARCHAR(128) NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tenants_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "tenants_schema_key" ON "tenants"("schema");

-- CreateIndex
CREATE UNIQUE INDEX "tenants_api_key_key" ON "tenants"("api_key");

-- AlterTable: colunas entram nullable para não quebrar as linhas existentes
ALTER TABLE "users" ADD COLUMN "account" VARCHAR(150);
ALTER TABLE "users" ADD COLUMN "tenant_id" BIGINT;
ALTER TABLE "users" ALTER COLUMN "email" DROP NOT NULL;

-- Backfill dos usuários existentes
DO $$
DECLARE
  v_slug   TEXT := 'ceom';
  v_tenant BIGINT;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "users") THEN
    RETURN;
  END IF;

  SELECT "id" INTO v_tenant FROM "tenants" WHERE "schema" = v_slug;

  IF v_tenant IS NULL THEN
    INSERT INTO "tenants" ("schema", "name", "api_key")
    VALUES (
      v_slug,
      v_slug,
      md5(random()::text || clock_timestamp()::text) ||
      md5(random()::text || clock_timestamp()::text)
    )
    RETURNING "id" INTO v_tenant;
  END IF;

  UPDATE "users" u
     SET "tenant_id" = v_tenant,
         "account" = d."account"
    FROM (
      SELECT "id",
             CASE WHEN rn = 1 THEN "local" ELSE "local" || '_' || "id"::text END
               || '@' || v_slug AS "account"
        FROM (
          SELECT "id",
                 lower(split_part(coalesce("email", 'user' || "id"::text), '@', 1)) AS "local",
                 row_number() OVER (
                   PARTITION BY lower(split_part(coalesce("email", 'user' || "id"::text), '@', 1))
                   ORDER BY "id"
                 ) AS rn
            FROM "users"
        ) base
    ) d
   WHERE u."id" = d."id";
END $$;

-- Agora que está preenchido, aperta as constraints
ALTER TABLE "users" ALTER COLUMN "account" SET NOT NULL;
ALTER TABLE "users" ALTER COLUMN "tenant_id" SET NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "users_account_key" ON "users"("account");

-- CreateIndex
CREATE INDEX "users_tenant_id_idx" ON "users"("tenant_id");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
