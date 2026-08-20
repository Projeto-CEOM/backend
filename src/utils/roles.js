const ROLES = ["admin", "owner", "editor", "viewer"];
const DEFAULT_ROLE = "viewer";

// Quem pode escrever nos dados de domínio (salas, sensores, limites, telegram).
const WRITER_ROLES = ["admin", "owner", "editor"];
// Quem pode ler.
const READER_ROLES = ROLES;
// Quem administra usuários.
const USER_MANAGER_ROLES = ["admin", "owner"];

// Roles que cada papel pode cadastrar. Admin não cria admin: todo admin nasce
// junto com o tenant (POST /tenants), com a senha de TENANT_ADMIN_PASSWORD.
const CREATABLE_ROLES = {
  admin: ["owner", "editor", "viewer"],
  owner: ["editor", "viewer"],
};

function isValidRole(role) {
  return ROLES.includes(role);
}

function creatableRoles(actorRole) {
  return CREATABLE_ROLES[actorRole] ?? [];
}

function canManageRole(actorRole, targetRole) {
  return creatableRoles(actorRole).includes(targetRole);
}

module.exports = {
  ROLES,
  DEFAULT_ROLE,
  WRITER_ROLES,
  READER_ROLES,
  USER_MANAGER_ROLES,
  CREATABLE_ROLES,
  isValidRole,
  creatableRoles,
  canManageRole,
};
