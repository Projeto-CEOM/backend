// Cria o primeiro tenant e o primeiro admin — o único caminho fora da API,
// já que POST /tenants exige um admin que ainda não existe.
// Idempotente: rodar de novo não duplica nada.
//
//   BOOTSTRAP_TENANT=ceom TENANT_ADMIN_PASSWORD=... npm run seed:bootstrap
require("dotenv/config");

const { prisma } = require("../src/services/ConnectDB");
const { ensureTenant, ensureAdminUser } = require("../src/services/TenantService");
const { slugify, isValidSlug } = require("../src/utils/tenantSlug");

async function main() {
  if (!process.env.TENANT_ADMIN_PASSWORD) {
    throw new Error(
      "TENANT_ADMIN_PASSWORD não configurado: é a senha do admin@<tenant>",
    );
  }

  const slug = slugify(process.env.BOOTSTRAP_TENANT ?? "ceom");

  if (!isValidSlug(slug)) {
    throw new Error(`BOOTSTRAP_TENANT inválido: virou o schema "${slug}"`);
  }

  const name = process.env.BOOTSTRAP_TENANT_NAME ?? slug;

  const { tenant, created } = await ensureTenant({ schema: slug, name });
  console.log(
    created
      ? `Tenant "${slug}" criado.`
      : `Tenant "${slug}" já existia — schema atualizado.`,
  );

  const { user, created: adminCreated } = await ensureAdminUser(tenant);
  console.log(
    adminCreated
      ? `Admin ${user.account} criado com a senha de TENANT_ADMIN_PASSWORD.`
      : `Admin ${user.account} já existia (senha não foi alterada).`,
  );

  console.log("\nLogin:   POST /api/auth/login");
  console.log(`         { "account": "${user.account}", "password": "<TENANT_ADMIN_PASSWORD>" }`);
  console.log(`API key: ${tenant.apiKey}   (header x-api-key na ingestão do ESP32)`);
}

main()
  .catch((err) => {
    console.error("Bootstrap falhou:", err.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    process.exit(process.exitCode ?? 0);
  });
