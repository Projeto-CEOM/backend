const { prisma } = require("../services/ConnectDB");
const { handleError } = require("../utils/handleError");
const { requireFields } = require("../utils/requiredFields");
const { parsePagination, paginated } = require("../utils/pagination");
const { toBigInt } = require("../utils/parseQuery");
const { slugify, isValidSlug, parseAccount } = require("../utils/tenantSlug");
const {
  createTenant,
  rotateApiKey,
  TenantError,
} = require("../services/TenantService");
const { dropSchema } = require("../services/TenantSchemaService");
const { disconnectTenantClient } = require("../services/TenantClient");
const tenantMongo = require("../services/TenantMongo");

const MIN_PASSWORD_LENGTH = 6;

const SORTABLE = ["id", "schema", "name", "createdAt"];

function serialize(tenant) {
  return {
    id: tenant.id.toString(),
    schema: tenant.schema,
    name: tenant.name,
    apiKey: tenant.apiKey,
    createdAt: tenant.createdAt,
    ...(tenant._count && { usersCount: tenant._count.users }),
    ...(tenant.users && {
      users: tenant.users.map((user) => ({
        id: user.id.toString(),
        account: user.account,
        name: user.name,
        role: user.role,
      })),
    }),
  };
}

function handleTenantError(res, err) {
  if (err instanceof TenantError) {
    return res.status(err.status).json({ error: err.message });
  }

  return handleError(res, err);
}

// Extrai a parte local do account do owner. Aceita "joao" ou "joao@<schema>",
// e recusa quando o domínio informado não é o schema do tenant.
function resolveOwnerLocal(res, account, schema) {
  const value = String(account).trim().toLowerCase();

  if (!value.includes("@")) return value;

  const parsed = parseAccount(value);

  if (!parsed || parsed.slug !== schema) {
    res.status(400).json({
      error: `O account do owner deve ser só a parte local ou terminar em @${schema}`,
    });
    return null;
  }

  return parsed.local;
}

async function create(req, res) {
  try {
    const { schema, name, account, password } = req.body;

    if (
      !requireFields(res, req.body, ["schema", "name", "account", "password"])
    )
      return;

    const slug = slugify(schema);

    if (!isValidSlug(slug)) {
      return res.status(400).json({
        error:
          "schema inválido: use de 3 a 63 caracteres, começando por letra (a-z), só letras, números e _",
      });
    }

    if (String(password).length < MIN_PASSWORD_LENGTH) {
      return res.status(400).json({
        error: `password deve ter ao menos ${MIN_PASSWORD_LENGTH} caracteres`,
      });
    }

    const ownerLocal = resolveOwnerLocal(res, account, slug);
    if (ownerLocal === null) return;

    if (!/^[a-z0-9._-]{2,}$/.test(ownerLocal)) {
      return res.status(400).json({
        error:
          "account inválido: use ao menos 2 caracteres entre letras, números, ponto, hífen e _",
      });
    }

    const tenant = await createTenant({
      schema: slug,
      name,
      account: ownerLocal,
      password,
    });

    res.status(201).json(serialize(tenant));
  } catch (err) {
    if (err.code === "P2002") {
      return res
        .status(409)
        .json({ error: "Já existe um tenant ou account com esses dados" });
    }
    return handleTenantError(res, err);
  }
}

async function findAll(req, res) {
  try {
    const paging = parsePagination(res, req.query, {
      sortable: SORTABLE,
      defaultSortBy: "createdAt",
    });
    if (!paging) return;

    const { q } = req.query;

    const where = q
      ? {
          OR: [
            { name: { contains: q, mode: "insensitive" } },
            { schema: { contains: slugify(q) } },
          ],
        }
      : {};

    const [tenants, total] = await Promise.all([
      prisma.tenant.findMany({
        where,
        include: { _count: { select: { users: true } } },
        orderBy: paging.orderBy,
        skip: paging.skip,
        take: paging.take,
      }),
      prisma.tenant.count({ where }),
    ]);

    res.json(paginated(tenants.map(serialize), total, paging));
  } catch (err) {
    return handleError(res, err);
  }
}

async function findById(req, res) {
  try {
    const tenantId = toBigInt(req.params.id);

    if (tenantId === null) {
      return res.status(400).json({ error: "id inválido" });
    }

    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      include: {
        _count: { select: { users: true } },
        users: { orderBy: { id: "asc" } },
      },
    });

    if (!tenant) {
      return res.status(404).json({ error: "Tenant não encontrado" });
    }

    res.json(serialize(tenant));
  } catch (err) {
    return handleError(res, err);
  }
}

async function update(req, res) {
  try {
    const tenantId = toBigInt(req.params.id);

    if (tenantId === null) {
      return res.status(400).json({ error: "id inválido" });
    }

    const { name } = req.body;

    if (name === undefined) {
      return res.status(400).json({
        error: "Só o name pode ser alterado; o schema de um tenant é imutável",
      });
    }

    const tenant = await prisma.tenant.update({
      where: { id: tenantId },
      data: { name },
    });

    res.json(serialize(tenant));
  } catch (err) {
    if (err.code === "P2025") {
      return res.status(404).json({ error: "Tenant não encontrado" });
    }
    return handleError(res, err);
  }
}

// Remove o tenant, seus usuários e TODOS os dados do schema. Irreversível,
// por isso exige ?confirm=<schema>.
async function remove(req, res) {
  try {
    const tenantId = toBigInt(req.params.id);

    if (tenantId === null) {
      return res.status(400).json({ error: "id inválido" });
    }

    const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });

    if (!tenant) {
      return res.status(404).json({ error: "Tenant não encontrado" });
    }

    if (req.query.confirm !== tenant.schema) {
      return res.status(400).json({
        error: `Remoção apaga o schema e todos os dados do tenant. Repita o schema em ?confirm=${tenant.schema}`,
      });
    }

    if (tenant.id === BigInt(req.user.tenantId)) {
      return res
        .status(400)
        .json({ error: "Não é possível remover o próprio tenant" });
    }

    await prisma.tenant.delete({ where: { id: tenant.id } });
    await disconnectTenantClient(tenant.schema);
    await dropSchema(tenant.schema);

    const mongo = tenantMongo.forTenant(tenant.id);
    await Promise.all([mongo.logs.deleteAll(), mongo.alerts.deleteAll()]);

    res.status(200).json({ message: "Tenant removido com sucesso" });
  } catch (err) {
    return handleError(res, err);
  }
}

async function rotateKey(req, res) {
  try {
    const tenantId = toBigInt(req.params.id);

    if (tenantId === null) {
      return res.status(400).json({ error: "id inválido" });
    }

    const tenant = await rotateApiKey(tenantId);

    res.json(serialize(tenant));
  } catch (err) {
    if (err.code === "P2025") {
      return res.status(404).json({ error: "Tenant não encontrado" });
    }
    return handleError(res, err);
  }
}

module.exports = { create, findAll, findById, update, remove, rotateKey };
