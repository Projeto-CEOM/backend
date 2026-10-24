// Limites herdáveis: sala -> ESP -> sensor. O nível de baixo só grava um
// limite próprio quando o valor enviado difere do que ele herdaria.

const LIMIT_FIELDS = {
  temperature: { min: "tempMin", max: "tempMax" },
  humidity: { min: "humidityMin", max: "humidityMax" },
};

function extractLimit(limits, type) {
  return (limits ?? []).find((l) => l.type === type) ?? null;
}

// `layers` em ordem de prioridade: [limitesDoSensor, limitesDoEsp, limitesDaSala].
function resolveLimits(...layers) {
  const resolved = {};

  for (const [type, fields] of Object.entries(LIMIT_FIELDS)) {
    const limit =
      layers.map((limits) => extractLimit(limits, type)).find(Boolean) ?? null;

    resolved[fields.min] =
      limit?.minValue != null ? Number(limit.minValue) : null;
    resolved[fields.max] =
      limit?.maxValue != null ? Number(limit.maxValue) : null;
  }

  return resolved;
}

// Tipos cujo min/max enviado no body difere do limite herdado.
function changedLimitTypes(body, inheritedLayers) {
  return Object.entries(LIMIT_FIELDS)
    .filter(([type, fields]) => {
      const inherited =
        inheritedLayers.map((limits) => extractLimit(limits, type)).find(Boolean) ??
        null;

      return (
        (body[fields.min] !== undefined &&
          Number(body[fields.min]) !== Number(inherited?.minValue ?? null)) ||
        (body[fields.max] !== undefined &&
          Number(body[fields.max]) !== Number(inherited?.maxValue ?? null))
      );
    })
    .map(([type]) => type);
}

// Dados de criação do limite próprio, completando o que faltar com o herdado.
function buildLimitData(body, type, inheritedLayers) {
  const fields = LIMIT_FIELDS[type];
  const inherited =
    inheritedLayers.map((limits) => extractLimit(limits, type)).find(Boolean) ??
    null;

  return {
    type,
    minValue: body[fields.min] ?? inherited?.minValue ?? null,
    maxValue: body[fields.max] ?? inherited?.maxValue ?? null,
  };
}

// `where` identifica o dono do limite: { espId, sensorPort } ou { espId, sensorPort: null }.
async function upsertLimit(db, where, type, body) {
  const fields = LIMIT_FIELDS[type];
  const minValue = body[fields.min];
  const maxValue = body[fields.max];

  const existing = await db.limit.findFirst({ where: { ...where, type } });

  if (existing) {
    await db.limit.update({
      where: { id: existing.id },
      data: { minValue, maxValue },
    });
  } else {
    await db.limit.create({
      data: { ...where, type, minValue, maxValue },
    });
  }
}

module.exports = {
  LIMIT_FIELDS,
  extractLimit,
  resolveLimits,
  changedLimitTypes,
  buildLimitData,
  upsertLimit,
};
