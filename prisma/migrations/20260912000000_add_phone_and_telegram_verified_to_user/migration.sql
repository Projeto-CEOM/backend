-- Coluna phone já existe fisicamente no banco (criada fora do Prisma).
-- Esta linha só registra a mudança no histórico, sem efeito real.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "phone" VARCHAR(20);

-- Campo novo: controla se o telefone do usuário foi verificado via Telegram
ALTER TABLE "users" ADD COLUMN "telegram_verified" BOOLEAN NOT NULL DEFAULT false;