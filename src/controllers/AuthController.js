const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const { prisma } = require("../services/ConnectDB");
const { handleError } = require("../utils/handleError");
const { requireFields } = require("../utils/requiredFields");
const { ROLES, DEFAULT_ROLE, isValidRole } = require("../utils/roles");

const SALT_ROUNDS = 10;

async function register(req, res) {
  try {
    const { name, email, password, permissions, role } = req.body;

    if (!requireFields(res, req.body, ["name", "email", "password"])) return;

    if (role !== undefined && !isValidRole(role)) {
      return res
        .status(400)
        .json({ error: `Role inválida. Use uma destas: ${ROLES.join(", ")}` });
    }

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      return res.status(409).json({ error: "Email já cadastrado" });
    }

    const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);

    const user = await prisma.user.create({
      data: {
        name,
        email,
        passwordHash,
        permissions,
        role: role ?? DEFAULT_ROLE,
      },
    });

    res.status(201).json({
      id: user.id.toString(),
      name: user.name,
      email: user.email,
      role: user.role,
    });
  } catch (err) {
    return handleError(res, err);
  }
}

async function login(req, res) {
  try {
    const { email, password } = req.body;

    if (!requireFields(res, req.body, ["email", "password"])) return;

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      return res.status(401).json({ error: "Credenciais inválidas" });
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      return res.status(401).json({ error: "Credenciais inválidas" });
    }

    const token = jwt.sign(
      { id: user.id.toString(), email: user.email, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: "7d" },
    );

    res.json({
      token,
      user: {
        id: user.id.toString(),
        name: user.name,
        email: user.email,
        role: user.role,
      },
    });
  } catch (err) {
    return handleError(res, err);
  }
}

module.exports = { register, login };
