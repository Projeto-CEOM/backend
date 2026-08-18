function decimalToNumber(value) {
  if (value === null || value === undefined) return null;

  const parsed = Number(value);
  return Number.isNaN(parsed) ? null : parsed;
}

module.exports = { decimalToNumber };
