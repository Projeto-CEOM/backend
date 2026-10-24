-- 0002_esps — tabela de ESPs; sensor passa a ser uma porta de um ESP,
-- identificado pela chave composta (esp_id, port).
-- Aplicado dentro do schema do tenant (search_path), nunca no public.
--
-- Dados existentes: cada sensor antigo vira um ESP próprio (mesma sala),
-- na porta 0. Leituras, resumos, limites e alertas são remapeados para
-- (esp_id, sensor_port) antes de sensor_id ser removido.

-- CreateTable
CREATE TABLE "esps" (
    "id" BIGSERIAL NOT NULL,
    "room_id" BIGINT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "legacy_sensor_id" BIGINT,

    CONSTRAINT "esps_pkey" PRIMARY KEY ("id")
);

INSERT INTO "esps" ("room_id", "created_at", "legacy_sensor_id")
SELECT "room_id", "created_at", "id" FROM "sensors";

-- DropForeignKey
ALTER TABLE "sensor_readings" DROP CONSTRAINT "sensor_readings_sensor_id_fkey";
ALTER TABLE "sensor_readings_summary" DROP CONSTRAINT "sensor_readings_summary_sensor_id_fkey";
ALTER TABLE "limits" DROP CONSTRAINT "limits_sensor_id_fkey";
ALTER TABLE "alert_logs" DROP CONSTRAINT "alert_logs_sensor_id_fkey";

-- DropIndex
DROP INDEX "sensors_identifier_key";
DROP INDEX "idx_readings_sensor_time";
DROP INDEX "idx_summary_sensor_time";

-- sensors: (esp_id, port) no lugar de id
ALTER TABLE "sensors"
ADD COLUMN "esp_id" BIGINT,
ADD COLUMN "port" INTEGER,
ADD COLUMN "enabled" BOOLEAN NOT NULL DEFAULT true;

UPDATE "sensors" s SET "esp_id" = e."id", "port" = 0
FROM "esps" e WHERE e."legacy_sensor_id" = s."id";

-- tabelas que apontavam para sensors.id
ALTER TABLE "sensor_readings" ADD COLUMN "esp_id" BIGINT, ADD COLUMN "sensor_port" INTEGER;
ALTER TABLE "sensor_readings_summary" ADD COLUMN "esp_id" BIGINT, ADD COLUMN "sensor_port" INTEGER;
ALTER TABLE "limits" ADD COLUMN "esp_id" BIGINT, ADD COLUMN "sensor_port" INTEGER;
ALTER TABLE "alert_logs" ADD COLUMN "esp_id" BIGINT, ADD COLUMN "sensor_port" INTEGER;

UPDATE "sensor_readings" t SET "esp_id" = s."esp_id", "sensor_port" = s."port"
FROM "sensors" s WHERE s."id" = t."sensor_id";

UPDATE "sensor_readings_summary" t SET "esp_id" = s."esp_id", "sensor_port" = s."port"
FROM "sensors" s WHERE s."id" = t."sensor_id";

UPDATE "limits" t SET "esp_id" = s."esp_id", "sensor_port" = s."port"
FROM "sensors" s WHERE s."id" = t."sensor_id";

UPDATE "alert_logs" t SET "esp_id" = s."esp_id", "sensor_port" = s."port"
FROM "sensors" s WHERE s."id" = t."sensor_id";

-- AlterTable
ALTER TABLE "sensors" DROP CONSTRAINT "sensors_pkey",
DROP COLUMN "id",
DROP COLUMN "identifier",
ALTER COLUMN "esp_id" SET NOT NULL,
ALTER COLUMN "port" SET NOT NULL,
ADD CONSTRAINT "sensors_pkey" PRIMARY KEY ("esp_id", "port");

ALTER TABLE "sensor_readings" DROP COLUMN "sensor_id",
ALTER COLUMN "esp_id" SET NOT NULL,
ALTER COLUMN "sensor_port" SET NOT NULL;

ALTER TABLE "sensor_readings_summary" DROP COLUMN "sensor_id",
ALTER COLUMN "esp_id" SET NOT NULL,
ALTER COLUMN "sensor_port" SET NOT NULL;

ALTER TABLE "limits" DROP COLUMN "sensor_id";

ALTER TABLE "alert_logs" DROP COLUMN "sensor_id";

ALTER TABLE "esps" DROP COLUMN "legacy_sensor_id";

-- CreateIndex
CREATE INDEX "idx_readings_sensor_time" ON "sensor_readings"("esp_id", "sensor_port", "recorded_at" DESC);
CREATE INDEX "idx_summary_sensor_time" ON "sensor_readings_summary"("esp_id", "sensor_port", "period_start" DESC);

-- AddForeignKey
ALTER TABLE "esps" ADD CONSTRAINT "esps_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "sensors" ADD CONSTRAINT "sensors_esp_id_fkey" FOREIGN KEY ("esp_id") REFERENCES "esps"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "sensor_readings" ADD CONSTRAINT "sensor_readings_esp_id_sensor_port_fkey" FOREIGN KEY ("esp_id", "sensor_port") REFERENCES "sensors"("esp_id", "port") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "sensor_readings_summary" ADD CONSTRAINT "sensor_readings_summary_esp_id_sensor_port_fkey" FOREIGN KEY ("esp_id", "sensor_port") REFERENCES "sensors"("esp_id", "port") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "limits" ADD CONSTRAINT "limits_esp_id_fkey" FOREIGN KEY ("esp_id") REFERENCES "esps"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "limits" ADD CONSTRAINT "limits_esp_id_sensor_port_fkey" FOREIGN KEY ("esp_id", "sensor_port") REFERENCES "sensors"("esp_id", "port") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "alert_logs" ADD CONSTRAINT "alert_logs_esp_id_sensor_port_fkey" FOREIGN KEY ("esp_id", "sensor_port") REFERENCES "sensors"("esp_id", "port") ON DELETE SET NULL ON UPDATE CASCADE;
