const { PrismaClient } = require("../generated/tenant");
const { PrismaPg } = require("@prisma/adapter-pg");
const { isValidSlug } = require("../utils/tenantSlug");

// Um PrismaClient por schema de tenant, cacheado pelo tempo de vida do
// processo. O adapter recebe `schema`, que vira o search_path das queries —
// é isso que faz o mesmo datamodel apontar para o schema certo.
const clients = new Map();

// Cada client abre seu próprio pool; com muitos tenants isso soma conexões,
// então cada um fica pequeno.
const POOL_MAX = Number(process.env.TENANT_POOL_MAX ?? 5);

function getTenantClient(schema) {
  if (!isValidSlug(schema)) {
    throw new Error(`Schema de tenant inválido: ${schema}`);
  }

  const cached = clients.get(schema);
  if (cached) return cached;

  const adapter = new PrismaPg(
    { connectionString: process.env.DATABASE_URL, max: POOL_MAX },
    { schema },
  );

  const client = new PrismaClient({ adapter });
  clients.set(schema, client);

  return client;
}

async function disconnectTenantClient(schema) {
  const client = clients.get(schema);
  if (!client) return;

  clients.delete(schema);
  await client.$disconnect().catch(() => {});
}

async function disconnectAllTenantClients() {
  const schemas = [...clients.keys()];
  await Promise.all(schemas.map(disconnectTenantClient));
}

module.exports = {
  getTenantClient,
  disconnectTenantClient,
  disconnectAllTenantClients,
};
