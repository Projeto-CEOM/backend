const bcrypt = require("bcrypt");
const { prisma } = require("../services/ConnectDB");
const { handleError } = require("../utils/handleError");
const { requireFields } = require("../utils/requiredFields");
const { parsePagination, paginated } = require("../utils/pagination");
const { toBigInt } = require("../utils/parseQuery");
const { buildAccount, parseAccount } = require("../utils/tenantSlug");
const { createVerification } = require("../utils/telegramVerification");
const { DEFAULT_ROLE, isValidRole, canManageRole, creatableRoles } =
  require("../utils/roles");
const { SALT_ROUNDS } = require("../services/TenantService");

const MIN_PASSWORD_LENGTH = 6;
const LOCAL_PATTERN = /^[a-z0-9._-]{2,}$/;

const SORTABLE = ["id", "account", "name", "role", "createdAt"];

function serialize(user) {
  return {
    id: user.id.toString(),
    tenantId: user.tenantId.toString(),
    account: user.account,
    name: user.name,
    email: user.email,
    permissions: user.permissions,
    role: user.role,
    createdAt: user.createdAt,
    phone: user.phone,
    telegramVerified: user.telegramVerified,
  };
}

// Admin gerencia owner/editor/viewer; owner gerencia editor/viewer.
// Ninguém gerencia outro admin — admin nasce junto com o tenant.
// O próprio usuário sempre pode editar os próprios dados (menos a role).
function denyManagement(req, target) {
  if (String(target.id) === String(req.user.id)) return null;

  if (!canManageRole(req.user.role, target.role)) {
    return `Sua role (${req.user.role}) só gerencia: ${creatableRoles(req.user.role).join(", ")}`;
  }

  return null;
}


// Aceita "maria" ou "maria@<schema>"; devolve o account completo do tenant atual.
function resolveAccount(res, account, schema) {
  const value = String(account).trim().toLowerCase();
  let local = value;

  if (value.includes("@")) {
    const parsed = parseAccount(value);

    if (!parsed || parsed.slug !== schema) {
      res.status(400).json({
        error: `O account deve ser só a parte local ou terminar em @${schema}`,
      });
      return null;
    }

    local = parsed.local;
  }

  if (!LOCAL_PATTERN.test(local)) {
    res.status(400).json({
      error:
        "account inválido: use ao menos 2 caracteres entre letras, números, ponto, hífen e _",
    });
    return null;
  }

  return buildAccount(local, schema);
}

async function create(req, res) {
  try {
    const { account, name, password, email, permissions, role } = req.body;

    if (!requireFields(res, req.body, ["account", "name", "password"])) return;

    const targetRole = role ?? DEFAULT_ROLE;

    if (!isValidRole(targetRole)) {
      return res.status(400).json({
        error: `Role inválida. Use uma destas: ${creatableRoles(req.user.role).join(", ")}`,
      });
    }

    if (!canManageRole(req.user.role, targetRole)) {
      return res.status(403).json({
        error: `Sua role (${req.user.role}) só cadastra: ${creatableRoles(req.user.role).join(", ")}`,
      });
    }

    if (String(password).length < MIN_PASSWORD_LENGTH) {
      return res.status(400).json({
        error: `password deve ter ao menos ${MIN_PASSWORD_LENGTH} caracteres`,
      });
    }

    const fullAccount = resolveAccount(res, account, req.tenant.schema);
    if (!fullAccount) return;

    const user = await prisma.user.create({
      data: {
        tenantId: req.tenant.id,
        account: fullAccount,
        name,
        email: email ?? null,
        permissions: permissions ?? null,
        passwordHash: await bcrypt.hash(password, SALT_ROUNDS),
        role: targetRole,
      },
    });

    res.status(201).json(serialize(user));
  } catch (err) {
    if (err.code === "P2002") {
      const field = err.meta?.target?.includes("email") ? "email" : "account";
      return res.status(409).json({ error: `Já existe um usuário com esse ${field}` });
    }
    return handleError(res, err);
  }
}

async function findAll(req, res) {
  try {
    const paging = parsePagination(res, req.query, {
      sortable: SORTABLE,
      defaultSortBy: "account",
      defaultSortOrder: "asc",
    });
    if (!paging) return;

    const { role, q } = req.query;

    const where = { tenantId: req.tenant.id };

    if (role) {
      if (!isValidRole(role)) {
        return res.status(400).json({ error: "role inválida" });
      }
      where.role = role;
    }

    if (q) {
      where.OR = [
        { account: { contains: String(q).toLowerCase() } },
        { name: { contains: q, mode: "insensitive" } },
      ];
    }

    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where,
        orderBy: paging.orderBy,
        skip: paging.skip,
        take: paging.take,
      }),
      prisma.user.count({ where }),
    ]);

    res.json(paginated(users.map(serialize), total, paging));
  } catch (err) {
    return handleError(res, err);
  }
}

async function findById(req, res) {
  try {
    const userId = toBigInt(req.params.id);

    if (userId === null) {
      return res.status(400).json({ error: "id inválido" });
    }

    const user = await prisma.user.findFirst({
      where: { id: userId, tenantId: req.tenant.id },
    });

    if (!user) {
      return res.status(404).json({ error: "Usuário não encontrado" });
    }

    res.json(serialize(user));
  } catch (err) {
    return handleError(res, err);
  }
}

async function update(req, res) {
  try {
    const userId = toBigInt(req.params.id);

    if (userId === null) {
      return res.status(400).json({ error: "id inválido" });
    }

    const target = await prisma.user.findFirst({
      where: { id: userId, tenantId: req.tenant.id },
    });

    if (!target) {
      return res.status(404).json({ error: "Usuário não encontrado" });
    }

    const denied = denyManagement(req, target);
    if (denied) return res.status(403).json({ error: denied });

    const { name, email, permissions, password, role, phone } = req.body;
    const data = {};

    if (name !== undefined) data.name = name;
    if (email !== undefined) data.email = email || null;
    if (permissions !== undefined) data.permissions = permissions || null;

    if (phone !== undefined && phone !== target.phone) {
      data.phone = phone || null;
      data.telegramVerified = false; // trocou telefone, precisa verificar de novo
    }

    if (password !== undefined) {
      if (String(password).length < MIN_PASSWORD_LENGTH) {
        return res.status(400).json({
          error: `password deve ter ao menos ${MIN_PASSWORD_LENGTH} caracteres`,
        });
      }
      data.passwordHash = await bcrypt.hash(password, SALT_ROUNDS);
    }

    if (role !== undefined && role !== target.role) {
      if (String(target.id) === String(req.user.id)) {
        return res
          .status(403)
          .json({ error: "Não é possível alterar a própria role" });
      }

      if (!isValidRole(role) || !canManageRole(req.user.role, role)) {
        return res.status(403).json({
          error: `Sua role (${req.user.role}) só atribui: ${creatableRoles(req.user.role).join(", ")}`,
        });
      }

      data.role = role;
    }

    const user = await prisma.user.update({ where: { id: userId }, data });

    res.json(serialize(user));
  } catch (err) {
    if (err.code === "P2002") {
      return res.status(409).json({ error: "Já existe um usuário com esse email" });
    }
    if (err.code === "P2025") {
      return res.status(404).json({ error: "Usuário não encontrado" });
    }
    return handleError(res, err);
  }
}

async function remove(req, res) {
  try {
    const userId = toBigInt(req.params.id);

    if (userId === null) {
      return res.status(400).json({ error: "id inválido" });
    }

    if (String(userId) === String(req.user.id)) {
      return res
        .status(400)
        .json({ error: "Não é possível remover o próprio usuário" });
    }

    const target = await prisma.user.findFirst({
      where: { id: userId, tenantId: req.tenant.id },
    });

    if (!target) {
      return res.status(404).json({ error: "Usuário não encontrado" });
    }

    const denied = denyManagement(req, target);
    if (denied) return res.status(403).json({ error: denied });

    await prisma.user.delete({ where: { id: userId } });

    res.status(200).json({ message: "Usuário removido com sucesso" });
  } catch (err) {
    if (err.code === "P2025") {
      return res.status(404).json({ error: "Usuário não encontrado" });
    }
    return handleError(res, err);
  }
}

/**
 * POST /users/telegram/verify/start
 * Gera o código e devolve o deep link do bot pro usuário logado se verificar.
 */
async function startTelegramVerification(req, res) {
  try {
    const user = await prisma.user.findFirst({
      where: { id: req.user.id, tenantId: req.tenant.id },
    });

    if (!user?.phone) {
      return res.status(400).json({ error: "Você precisa ter um telefone cadastrado" });
    }

    const code = createVerification(user.id);
    const botUsername = process.env.TELEGRAM_BOT_USERNAME;
    const link = `https://t.me/${botUsername}?start=${code}`;

    res.status(200).json({ link });
  } catch (err) {
    return handleError(res, err);
  }
}

module.exports = {
  create,
  findAll,
  findById,
  update,
  remove,
  startTelegramVerification,
};