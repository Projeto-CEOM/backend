const requireRole = require("./RequireRole");

function allowSelfOrRole(...allowedRoles) {
  const roleGuard = requireRole(...allowedRoles);

  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: "Token não fornecido" });
    }

    if (req.params.id && String(req.params.id) === String(req.user.id)) {
      return next();
    }

    return roleGuard(req, res, next);
  };
}

module.exports = allowSelfOrRole;
