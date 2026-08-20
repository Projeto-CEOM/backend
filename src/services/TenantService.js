const crypto = require("crypto");
const bcrypt = require("bcrypt");
const { prisma } = require("./ConnectDB");
const {
  provisionSchema,
  dropSchema,
  schemaExists,
} = require("./TenantSchemaService");
const { buildAccount } = require("../utils/tenantSlug");

const SALT_ROUNDS = 10;
const ADMIN_LOCAL = "admin";

// Erro de regra de negócio: o controller traduz em status + mensagem.
class TenantError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "TenantError";
    this.status = status;
  }
}

function generateApiKey() {
  return `ceom_${crypto.randomBytes(32).toString("hex")}`;
}

function adminPassword() {
  const password = process.env.TENANT_ADMIN_PASSWORD;

  if (!password) {
    throw new TenantError(
      500,
      "TENANT_ADMIN_PASSWORD não configurado no ambiente",
    );
  }

  return password;
}

// Cria o tenant inteiro: schema no Postgres com as tabelas de domínio, o
// admin@<slug> (senha do .env) e o owner informado no cadastro.
// Se qualquer etapa falhar, desfaz o que já tinha sido criado.
async function createTenant({ schema, name, account, password }) {
  const existing = await prisma.tenant.findUnique({ where: { schema } });

  if (existing) {
    throw new TenantError(409, `Já existe um tenant com o schema ${schema}`);
  }

  if (await schemaExists(schema)) {
    throw new TenantError(
      409,
      `Já existe um schema ${schema} no banco que não pertence a nenhum tenant`,
    );
  }

  const ownerAccount = buildAccount(account, schema);
  const adminAccount = buildAccount(ADMIN_LOCAL, schema);

  if (ownerAccount === adminAccount) {
    throw new TenantError(
      409,
      `O account "${ADMIN_LOCAL}" é reservado: ele é criado automaticamente com o tenant`,
    );
  }

  const [ownerHash, adminHash] = await Promise.all([
    bcrypt.hash(password, SALT_ROUNDS),
    bcrypt.hash(adminPassword(), SALT_ROUNDS),
  ]);

  const tenant = await prisma.tenant.create({
    data: {
      schema,
      name,
      apiKey: generateApiKey(),
      users: {
        create: [
          {
            account: adminAccount,
            name: `Administrador ${name}`,
            passwordHash: adminHash,
            role: "admin",
          },
          {
            account: ownerAccount,
            name,
            passwordHash: ownerHash,
            role: "owner",
          },
        ],
      },
    },
    include: { users: { orderBy: { id: "asc" } } },
  });

  try {
    await provisionSchema(schema);
  } catch (err) {
    await prisma.tenant.delete({ where: { id: tenant.id } }).catch(() => {});
    await dropSchema(schema).catch(() => {});
    throw err;
  }

  return tenant;
}

// Usado pelo seed de bootstrap: cria se não existir, não reclama se já existe.
async function ensureTenant({ schema, name }) {
  const existing = await prisma.tenant.findUnique({ where: { schema } });

  const tenant =
    existing ??
    (await prisma.tenant.create({
      data: { schema, name, apiKey: generateApiKey() },
    }));

  await provisionSchema(schema);

  return { tenant, created: !existing };
}

async function ensureAdminUser(tenant) {
  const account = buildAccount(ADMIN_LOCAL, tenant.schema);
  const existing = await prisma.user.findUnique({ where: { account } });

  if (existing) return { user: existing, created: false };

  const user = await prisma.user.create({
    data: {
      tenantId: tenant.id,
      account,
      name: `Administrador ${tenant.name}`,
      passwordHash: await bcrypt.hash(adminPassword(), SALT_ROUNDS),
      role: "admin",
    },
  });

  return { user, created: true };
}

async function rotateApiKey(tenantId) {
  return prisma.tenant.update({
    where: { id: tenantId },
    data: { apiKey: generateApiKey() },
  });
}

module.exports = {
  TenantError,
  ADMIN_LOCAL,
  SALT_ROUNDS,
  generateApiKey,
  createTenant,
  ensureTenant,
  ensureAdminUser,
  rotateApiKey,
};
