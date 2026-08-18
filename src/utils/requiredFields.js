function isEmpty(value) {
  if (value === undefined || value === null) return true;
  if (typeof value === "string" && value.trim() === "") return true;
  return false;
}

function findMissingFields(source, fields) {
  return fields.filter((field) => isEmpty(source?.[field]));
}

function requireFields(res, source, fields) {
  const missing = findMissingFields(source, fields);

  if (missing.length === 0) return true;

  res.status(400).json({
    error: `Campos obrigatórios faltando: ${missing.join(", ")}`,
  });

  return false;
}

module.exports = { requireFields, findMissingFields };
