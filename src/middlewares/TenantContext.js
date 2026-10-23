const { prisma } = require("../services/ConnectDB");
const { getTenantClient } = require("../services/TenantClient");
const tenantMongo = require("../services/TenantMongo");
const { handleError } = require("../utils/handleError");
const { slugify } = require("../utils/tenantSlug");

const TENANT_HEADER = "x-tenant";

function attach(req, tenant) {
  req.tenant = {
    id: tenant.id,
    schema: tenant.schema,
    name: tenant.name,
  };
  req.db = getTenantClient(tenant.schema);
  req.mongo = tenantMongo.forTenant(tenant.id);
}

// Descobre em qual schema a requisição vai operar e pendura o client dele em
// `req.db` (domínio, Postgres) e `req.mongo` (logs e alertas). Por padrão é o
// tenant do token; admin pode apontar para outro tenant mandando o header
// X-Tenant: <slug>.
async function tenantContext(req, res, next) {
  try {
    if (!req.user) {
      return res.status(401).json({ error: "Token não fornecido" });
    }

    const requested = req.headers[TENANT_HEADER];

    if (requested && String(requested).trim() !== "") {
      const slug = slugify(requested);

      if (slug !== req.user.schema) {
        if (req.user.role !== "admin") {
          return res
            .status(403)
            .json({ error: "Somente admin pode operar em outro tenant" });
        }

        const tenant = await prisma.tenant.findUnique({
          where: { schema: slug },
        });

        if (!tenant) {
          return res.status(404).json({ error: "Tenant não encontrado" });
        }

        attach(req, tenant);
        return next();
      }
    }

    const tenant = await prisma.tenant.findUnique({
      where: { id: BigInt(req.user.tenantId) },
    });

    if (!tenant) {
      return res.status(401).json({ error: "Tenant do token não existe mais" });
    }

    attach(req, tenant);
    next();
  } catch (err) {
    return handleError(res, err);
  }
}

module.exports = tenantContext;
module.exports.TENANT_HEADER = TENANT_HEADER;
