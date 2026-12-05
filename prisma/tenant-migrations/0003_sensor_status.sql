-- 0003_sensor_status — estado do sensor no fluxo de cadastro pelo ESP.
-- ATIVO: funcionando | PROCURANDO: aguardando o ESP achar/reendereçar
-- | FALHOU: o ESP não achou o sensor.
-- Aplicado dentro do schema do tenant (search_path), nunca no public.
-- Sensores existentes ficam ATIVO pelo DEFAULT.

-- AlterTable
ALTER TABLE "sensors"
ADD COLUMN "status" VARCHAR(20) NOT NULL DEFAULT 'ATIVO';

ALTER TABLE "sensors"
ADD CONSTRAINT "sensors_status_check"
CHECK ("status" IN ('ATIVO', 'PROCURANDO', 'FALHOU'));