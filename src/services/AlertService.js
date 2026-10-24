const { getValidLimit } = require("./LimitService");
const { notifyRoom } = require("./TelegramService");
const { decimalToNumber } = require("../utils/decimalToNumber");

const READING_TYPES = [
  {
    type: "temperature",
    field: "tempValue",
    label: "Temperatura",
    unit: "°C",
  },
  { type: "humidity", field: "humValue", label: "Umidade", unit: "%" },
  { type: "co2", field: "co2Value", label: "CO2", unit: "ppm" },
];

const HIGH = "high";
const LOW = "low";
const OK = "ok";

function buildAlertType(type, status) {
  return `${type}_${status}`;
}

function formatValue(value) {
  return Number(value).toFixed(2);
}

function buildMessage({ config, status, value, limit, sensor }) {
  const local = sensor.room?.name ?? "sala não definida";
  const origem = `ESP ${sensor.espId} porta ${sensor.port} (${local})`;

  if (status === OK) {
    return `✅ ${config.label} normalizada em ${origem}: ${formatValue(value)} ${config.unit}`;
  }

  const isHigh = status === HIGH;
  const boundary = decimalToNumber(isHigh ? limit.maxValue : limit.minValue);

  return (
    `🚨 ${config.label} ${isHigh ? "acima do máximo" : "abaixo do mínimo"} em ${origem}: ` +
    `${formatValue(value)} ${config.unit} (limite ${formatValue(boundary)} ${config.unit})`
  );
}

async function findLastStatus(db, sensor, type) {
  const last = await db.alertLog.findFirst({
    where: {
      espId: sensor.espId,
      sensorPort: sensor.port,
      alertType: { startsWith: `${type}_` },
    },
    orderBy: { triggeredAt: "desc" },
  });

  return last?.alertType ?? null;
}

function resolveStatus(value, limit) {
  const min = decimalToNumber(limit.minValue);
  const max = decimalToNumber(limit.maxValue);

  if (min !== null && value < min) return LOW;
  if (max !== null && value > max) return HIGH;

  return OK;
}

async function registerAlert(db, { sensor, config, status, value, limit }) {
  const message = buildMessage({ config, status, value, limit, sensor });

  const alert = await db.alertLog.create({
    data: {
      roomId: sensor.roomId,
      espId: sensor.espId,
      sensorPort: sensor.port,
      alertType: buildAlertType(config.type, status),
      value,
      message,
    },
  });

  try {
    await notifyRoom(db, sensor.roomId, message);
  } catch (err) {
    console.error("Falha ao notificar Telegram:", err.message);
  }

  return alert;
}

// `db` é o client do schema do tenant da leitura (req.db).
async function evaluateReading(db, reading, sensor) {
  if (!sensor?.roomId) return [];

  const created = [];

  for (const config of READING_TYPES) {
    const value = decimalToNumber(reading[config.field]);
    if (value === null) continue;

    const limit = await getValidLimit(db, sensor, config.type);
    if (!limit) continue;

    const status = resolveStatus(value, limit);
    const lastStatus = await findLastStatus(db, sensor, config.type);

    if (status === OK && (lastStatus === null || lastStatus === buildAlertType(config.type, OK))) {
      continue;
    }

    if (lastStatus === buildAlertType(config.type, status)) continue;

    created.push(
      await registerAlert(db, { sensor, config, status, value, limit }),
    );
  }

  return created;
}

module.exports = { evaluateReading, READING_TYPES };
