function toBigInt(value) {
  if (value === undefined || value === null || value === "") return null;

  try {
    return BigInt(value);
  } catch {
    return null;
  }
}

// Porta de sensor no ESP: inteiro >= 0.
function toPort(value) {
  if (value === undefined || value === null || value === "") return null;

  const port = Number(value);
  return Number.isInteger(port) && port >= 0 ? port : null;
}

function toDate(value) {
  if (value === undefined || value === null || value === "") return null;

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function toDateRange(from, to) {
  const range = {};

  const start = toDate(from);
  const end = toDate(to);

  if (start) range.gte = start;
  if (end) range.lte = end;

  return Object.keys(range).length > 0 ? range : null;
}

function toMongoDateRange(from, to) {
  const range = toDateRange(from, to);

  if (!range) return null;

  const mongo = {};

  if (range.gte) mongo.$gte = range.gte;
  if (range.lte) mongo.$lte = range.lte;

  return mongo;
}

// Paginação e ordenação ficam em src/utils/pagination.js.
module.exports = { toBigInt, toPort, toDate, toDateRange, toMongoDateRange };
