const ROLES = ["admin", "viewer"];
const DEFAULT_ROLE = "viewer";

function isValidRole(role) {
  return ROLES.includes(role);
}

module.exports = { ROLES, DEFAULT_ROLE, isValidRole };
