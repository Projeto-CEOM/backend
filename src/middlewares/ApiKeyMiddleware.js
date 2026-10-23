const { prisma } = require("../services/ConnectDB");
const { getTenantClient } = require("../services/TenantClient");
const tenantMongo = require("../services/TenantMongo");
const { handleError } = require("../utils/handleError");

const API_KEY_HEADER = "x-api-key";

// Autenticação dos dispositivos (ESP32): a api_key identifica o tenant e,
// com ele, o schema onde a leitura vai ser gravada. Não tem usuário associado.
async function apiKeyContext(req, res, next) {
  try {
    const key = req.headers[API_KEY_HEADER];

    if (!key || String(key).trim() === "") {
      return res.status(401).json({ error: "API key não fornecida" });
    }

    const tenant = await prisma.tenant.findUnique({
      where: { apiKey: String(key).trim() },
    });

    if (!tenant) {
      return res.status(401).json({ error: "API key inválida" });
    }

    req.tenant = { id: tenant.id, schema: tenant.schema, name: tenant.name };
    req.db = getTenantClient(tenant.schema);
    req.mongo = tenantMongo.forTenant(tenant.id);
    req.apiKeyAuth = true;

    next();
  } catch (err) {
    return handleError(res, err);
  }
}

// Usa a api_key quando o header estiver presente; senão cai na cadeia normal
// de JWT (auth -> tenant -> role).
function apiKeyOr(...middlewares) {
  return (req, res, next) => {
    if (req.headers[API_KEY_HEADER]) {
      return apiKeyContext(req, res, next);
    }

    if (!req.headers.authorization) {
      return res.status(401).json({
        error:
          "Autenticação ausente: envie x-api-key (dispositivo) ou Authorization: Bearer <token>",
      });
    }

    let index = 0;

    const run = (err) => {
      if (err) return next(err);

      const middleware = middlewares[index++];
      if (!middleware) return next();

      middleware(req, res, run);
    };

    run();
  };
}

module.exports = apiKeyContext;
module.exports.apiKeyContext = apiKeyContext;
module.exports.apiKeyOr = apiKeyOr;
module.exports.API_KEY_HEADER = API_KEY_HEADER;
