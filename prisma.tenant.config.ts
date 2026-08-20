// Config do datamodel replicado em cada schema de tenant.
// Usada só por `prisma generate` (client do tenant) e por `prisma migrate diff`
// para gerar o SQL de prisma/tenant-migrations. NUNCA rode `prisma migrate`
// com esta config: ela criaria as tabelas de domínio no schema public.
import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/tenant/schema.prisma",
  datasource: {
    url: process.env["DATABASE_URL"],
  },
});
