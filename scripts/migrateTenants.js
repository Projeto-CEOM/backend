// Aplica os .sql pendentes de prisma/tenant-migrations em TODOS os schemas de
// tenant. Rode sempre que adicionar uma migration de tenant (o deploy já roda).
require("dotenv/config");

const { prisma } = require("../src/services/ConnectDB");
const { applyMigrations } = require("../src/services/TenantSchemaService");

async function main() {
  const tenants = await prisma.tenant.findMany({ orderBy: { id: "asc" } });

  if (tenants.length === 0) {
    console.log("Nenhum tenant cadastrado — nada a migrar.");
    return;
  }

  for (const tenant of tenants) {
    const executed = await applyMigrations(tenant.schema);

    console.log(
      executed.length > 0
        ? `${tenant.schema}: aplicadas ${executed.join(", ")}`
        : `${tenant.schema}: já estava atualizado`,
    );
  }
}

main()
  .catch((err) => {
    console.error("Migração de tenants falhou:", err.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    process.exit(process.exitCode ?? 0);
  });
