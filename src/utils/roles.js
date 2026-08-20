const ROLES = ["admin", "owner", "editor", "viewer"];
const DEFAULT_ROLE = "viewer";

function isValidRole(role) {
  return ROLES.includes(role);
}

module.exports = { ROLES, DEFAULT_ROLE, isValidRole };
