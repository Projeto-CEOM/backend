const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const { prisma } = require("../services/ConnectDB");
const { handleError } = require("../utils/handleError");
const { requireFields } = require("../utils/requiredFields");
const { parseAccount } = require("../utils/tenantSlug");

const TOKEN_EXPIRATION = "7d";

function serializeUser(user) {
  return {
    id: user.id.toString(),
    account: user.account,
    name: user.name,
    email: user.email,
    role: user.role,
    phone: user.phone,
    telegramVerified: user.telegramVerified,
    tenant: user.tenant
      ? {
          id: user.tenant.id.toString(),
          schema: user.tenant.schema,
          name: user.tenant.name,
        }
      : null,
  };
}

// Auto-cadastro não existe mais: usuário é criado por admin ou owner.
async function register(req, res) {
  res.status(403).json({
    error:
      "Auto-cadastro desabilitado. Usuários são cadastrados por admin ou owner em POST /users",
  });
}

async function login(req, res) {
  try {
    const { account, password } = req.body;

    if (!requireFields(res, req.body, ["account", "password"])) return;

    const parsed = parseAccount(account);

    if (!parsed) {
      return res
        .status(400)
        .json({ error: "Informe o account no formato usuario@tenant" });
    }

    const user = await prisma.user.findUnique({
      where: { account: `${parsed.local}@${parsed.slug}` },
      include: { tenant: true },
    });

    if (!user) {
      return res.status(401).json({ error: "Credenciais inválidas" });
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      return res.status(401).json({ error: "Credenciais inválidas" });
    }

    const token = jwt.sign(
      {
        id: user.id.toString(),
        account: user.account,
        role: user.role,
        tenantId: user.tenantId.toString(),
        telegramVerified: user.telegramVerified,
        phone: user.phone,
        schema: user.tenant.schema,
      },
      process.env.JWT_SECRET,
      { expiresIn: TOKEN_EXPIRATION },
    );

    res.json({ token, user: serializeUser(user) });
  } catch (err) {
    return handleError(res, err);
  }
}

// Dados atualizados do dono do token — útil pro front revalidar sessão.
async function me(req, res) {
  try {
    const user = await prisma.user.findUnique({
      where: { id: BigInt(req.user.id) },
      include: { tenant: true },
    });

    if (!user) {
      return res.status(401).json({ error: "Usuário não existe mais" });
    }

    res.json(serializeUser(user));
  } catch (err) {
    return handleError(res, err);
  }
}

module.exports = { register, login, me, serializeUser };
