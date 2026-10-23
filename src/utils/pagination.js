const DEFAULT_PAGE = 1;
const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 1000;
const ORDERS = ["asc", "desc"];

function toPositiveInt(value, fallback, max) {
  const parsed = Number(value);

  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;

  return max ? Math.min(Math.floor(parsed), max) : Math.floor(parsed);
}

// Lê page/pageSize/sortBy/sortOrder da query e devolve o que o Prisma precisa
// (skip/take/orderBy). Responde 400 e devolve null quando sortBy/sortOrder são
// inválidos — use como `const paging = parsePagination(...); if (!paging) return;`
//
// `sortable` mapeia o nome público do campo -> caminho no orderBy do Prisma.
// Aceita array (nome igual ao do modelo) ou objeto para campos aninhados.
function parsePagination(res, query = {}, options = {}) {
  const {
    sortable = {},
    defaultSortBy,
    defaultSortOrder = "desc",
    defaultPageSize = DEFAULT_PAGE_SIZE,
    maxPageSize = MAX_PAGE_SIZE,
  } = options;

  const fields = Array.isArray(sortable)
    ? Object.fromEntries(sortable.map((field) => [field, field]))
    : sortable;

  const allowed = Object.keys(fields);
  const sortBy = query.sortBy ?? defaultSortBy ?? allowed[0];

  if (sortBy && !allowed.includes(sortBy)) {
    res.status(400).json({
      error: `sortBy inválido. Use um destes: ${allowed.join(", ")}`,
    });
    return null;
  }

  const sortOrder = String(query.sortOrder ?? defaultSortOrder).toLowerCase();

  if (!ORDERS.includes(sortOrder)) {
    res.status(400).json({ error: "sortOrder inválido. Use asc ou desc" });
    return null;
  }

  const page = toPositiveInt(query.page, DEFAULT_PAGE);
  // `limit` continua aceito como apelido de pageSize (compatibilidade).
  const pageSize = toPositiveInt(
    query.pageSize ?? query.limit,
    defaultPageSize,
    maxPageSize,
  );

  return {
    page,
    pageSize,
    skip: (page - 1) * pageSize,
    take: pageSize,
    sortBy,
    sortOrder,
    orderBy: sortBy ? buildOrderBy(fields[sortBy], sortOrder) : undefined,
  };
}

// "sensor.identifier" -> { sensor: { identifier: "asc" } }
function buildOrderBy(path, order) {
  return path
    .split(".")
    .reduceRight((acc, key) => ({ [key]: acc }), order);
}

function mongoSort(sortable, paging) {
  const path = sortable[paging.sortBy];

  if (!path) return {};

  return { [path]: paging.sortOrder === "asc" ? 1 : -1 };
}

// Envelope padrão de toda listagem da API.
function paginated(items, total, paging) {
  return {
    data: items,
    meta: {
      page: paging.page,
      pageSize: paging.pageSize,
      total,
      totalPages: paging.pageSize > 0 ? Math.ceil(total / paging.pageSize) : 0,
      sortBy: paging.sortBy ?? null,
      sortOrder: paging.sortOrder,
    },
  };
}

module.exports = {
  parsePagination,
  paginated,
  mongoSort,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
};
