// Nome de schema do Postgres: minúsculo, começa com letra, só [a-z0-9_].
// O slug é também o domínio do login (joao@empresa_x), então é canônico:
// o que entra vira slug e é assim que aparece em todo lugar.
const SLUG_PATTERN = /^[a-z][a-z0-9_]{2,62}$/;

const RESERVED_SLUGS = [
  "public",
  "information_schema",
  "pg_catalog",
  "pg_toast",
  "pg_temp",
];

function slugify(value) {
  return String(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 63);
}

function isValidSlug(slug) {
  if (!SLUG_PATTERN.test(slug)) return false;
  if (RESERVED_SLUGS.includes(slug)) return false;
  return !slug.startsWith("pg_");
}

// "joao@empresa_x" -> { local: "joao", slug: "empresa_x" }
function parseAccount(account) {
  const value = String(account ?? "").trim().toLowerCase();
  const at = value.lastIndexOf("@");

  if (at <= 0 || at === value.length - 1) return null;

  return { local: value.slice(0, at), slug: value.slice(at + 1) };
}

function buildAccount(local, slug) {
  return `${String(local).trim().toLowerCase()}@${slug}`;
}

module.exports = {
  SLUG_PATTERN,
  RESERVED_SLUGS,
  slugify,
  isValidSlug,
  parseAccount,
  buildAccount,
};
