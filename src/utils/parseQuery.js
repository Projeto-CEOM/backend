function toBigInt(value) {
  if (value === undefined || value === null || value === "") return null;

  try {
    return BigInt(value);
  } catch {
    return null;
  }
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

function toLimit(value, fallback = 100, max = 1000) {
  const parsed = Number(value);

  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;

  return Math.min(Math.floor(parsed), max);
}

module.exports = { toBigInt, toDate, toDateRange, toLimit };
