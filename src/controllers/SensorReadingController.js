const { handleError } = require("../utils/handleError");
const { toBigInt, toPort, toMongoDateRange } = require("../utils/parseQuery");
const { requireFields } = require("../utils/requiredFields");
const {
  parsePagination,
  paginated,
  mongoSort,
} = require("../utils/pagination");
const { decimalToNumber } = require("../utils/decimalToNumber");
const { evaluateReading } = require("../services/AlertService");
const { VALUE_FIELDS } = require("../services/LogRepository");

const SORTABLE = {
  recordedAt: "recordedAt",
  tempValue: "tempValue",
  humValue: "humValue",
  co2Value: "co2Value",
  espId: "meta.espId",
  sensorPort: "meta.sensorPort",
};

function serialize(doc, roomName = null) {
  return {
    id: doc._id.toString(),
    espId: doc.meta.espId,
    sensorPort: doc.meta.sensorPort,
    roomId: doc.meta.roomId,
    roomName: roomName ?? null,
    tempValue: decimalToNumber(doc.tempValue),
    humValue: decimalToNumber(doc.humValue),
    co2Value: decimalToNumber(doc.co2Value),
    recordedAt: doc.recordedAt,
  };
}

function serializeAlert(alert) {
  return {
    id: alert._id.toString(),
    alertType: alert.alertType,
    value: decimalToNumber(alert.value),
    message: alert.message,
    triggeredAt: alert.triggeredAt,
  };
}

function toBigIntList(ids) {
  return [...new Set(ids.filter(Boolean))]
    .map((id) => toBigInt(id))
    .filter((id) => id !== null);
}

// Sensor não tem nome (a chave é espId + port); só o nome da sala vem do Postgres.
async function loadRoomNames(db, roomIds) {
  const roomKeys = toBigIntList(roomIds);

  const rooms = roomKeys.length
    ? await db.room.findMany({
        where: { id: { in: roomKeys } },
        select: { id: true, name: true },
      })
    : [];

  return new Map(rooms.map((r) => [r.id.toString(), r.name]));
}

function roomNameOf(roomNames, roomId) {
  return roomId ? (roomNames.get(roomId) ?? null) : null;
}

function parseValues(body) {
  const values = {};
  const invalid = [];

  for (const field of VALUE_FIELDS) {
    const raw = body[field];

    if (raw === undefined || raw === null || raw === "") {
      values[field] = null;
      continue;
    }

    const parsed = Number(raw);

    if (Number.isNaN(parsed)) {
      invalid.push(field);
    } else {
      values[field] = parsed;
    }
  }

  return { values, invalid };
}

async function create(req, res) {
  try {
    const { espId, port, recordedAt } = req.body;

    if (!requireFields(res, req.body, ["espId", "port"])) return;

    const parsedEspId = toBigInt(espId);
    if (parsedEspId === null) {
      return res.status(400).json({ error: "espId inválido" });
    }

    const parsedPort = toPort(port);
    if (parsedPort === null) {
      return res.status(400).json({ error: "port inválida" });
    }

    const sensor = await req.db.sensor.findUnique({
      where: { espId_port: { espId: parsedEspId, port: parsedPort } },
      include: { room: true },
    });

    if (!sensor) {
      return res.status(404).json({ error: "Sensor não encontrado" });
    }

    if (!sensor.enabled) {
      return res.status(409).json({ error: "Sensor desabilitado" });
    }

    if (sensor.status !== "ATIVO") {
      return res.status(409).json({ error: "Sensor ainda não confirmado" });
    }

    const { values, invalid } = parseValues(req.body);

    if (invalid.length > 0) {
      return res
        .status(400)
        .json({ error: `Valores inválidos: ${invalid.join(", ")}` });
    }

    if (VALUE_FIELDS.every((field) => values[field] === null)) {
      return res.status(400).json({
        error: "Informe ao menos um valor: tempValue, humValue ou co2Value",
      });
    }

    const parsedRecordedAt = recordedAt ? new Date(recordedAt) : null;

    if (parsedRecordedAt && Number.isNaN(parsedRecordedAt.getTime())) {
      return res.status(400).json({ error: "recordedAt inválido" });
    }

    const reading = await req.mongo.logs.insert({
      espId: sensor.espId,
      sensorPort: sensor.port,
      roomId: sensor.roomId,
      recordedAt: parsedRecordedAt,
      ...values,
    });

    let alerts = [];

    try {
      alerts = await evaluateReading(req.db, req.mongo.alerts, reading, sensor);
    } catch (err) {
      console.error("Falha ao avaliar alertas da leitura:", err.message);
    }

    res.status(201).json({
      ...serialize(reading, sensor.room?.name ?? null),
      alerts: alerts.map(serializeAlert),
    });
  } catch (err) {
    return handleError(res, err);
  }
}

async function findAll(req, res) {
  try {
    const { espId, port, roomId, from, to } = req.query;

    const paging = parsePagination(res, req.query, {
      sortable: SORTABLE,
      defaultSortBy: "recordedAt",
    });
    if (!paging) return;

    const filter = {};

    if (espId) {
      const parsedEspId = toBigInt(espId);

      if (parsedEspId === null) {
        return res.status(400).json({ error: "espId inválido" });
      }

      filter.espId = parsedEspId;
    }

    if (port !== undefined && port !== "") {
      const parsedPort = toPort(port);

      if (parsedPort === null) {
        return res.status(400).json({ error: "port inválida" });
      }

      filter.sensorPort = parsedPort;
    }

    if (roomId) {
      const parsedRoomId = toBigInt(roomId);

      if (parsedRoomId === null) {
        return res.status(400).json({ error: "roomId inválido" });
      }

      filter.roomId = parsedRoomId;
    }

    const recordedAt = toMongoDateRange(from, to);
    if (recordedAt) filter.recordedAt = recordedAt;

    const { items, total } = await req.mongo.logs.findPage({
      ...filter,
      sort: mongoSort(SORTABLE, paging),
      skip: paging.skip,
      limit: paging.take,
    });

    const roomNames = await loadRoomNames(
      req.db,
      items.map((doc) => doc.meta.roomId),
    );

    const data = items.map((doc) =>
      serialize(doc, roomNameOf(roomNames, doc.meta.roomId)),
    );

    res.json(paginated(data, total, paging));
  } catch (err) {
    return handleError(res, err);
  }
}

const GRANULARITIES = { hour: 3_600_000, day: 86_400_000 };
const DEFAULT_TIMEZONE = "America/Sao_Paulo";
const DEFAULT_WINDOW_MS = 30 * 86_400_000;
const MAX_BUCKETS = 5000;
const AUTO_HOUR_LIMIT_MS = 14 * 86_400_000;

function statsOf(bucket, prefix, avgKey) {
  const count = Number(bucket[`${prefix}Count`] ?? 0);
  const value = (key) =>
    count === 0 ? null : decimalToNumber(bucket[`${prefix}${key}`]);

  return {
    count,
    [`${prefix}Count`]: count,
    [`${prefix}Sum`]: value("Sum"),
    [`${prefix}SumSq`]: value("SumSq"),
    [`${prefix}Min`]: value("Min"),
    [`${prefix}Max`]: value("Max"),
    [avgKey]: count === 0 ? null : decimalToNumber(bucket[avgKey]),
  };
}

function serializeBucket(bucket, roomNames) {
  const { espId, sensorPort, roomId, periodStart } = bucket._id;

  const { count: tempCount, ...temp } = statsOf(bucket, "temp", "avgTemp");
  const { count: humCount, ...hum } = statsOf(bucket, "hum", "avgHum");

  return {
    espId: espId ?? null,
    sensorPort: sensorPort ?? null,
    roomId: roomId ?? null,
    roomName: roomNameOf(roomNames, roomId),
    periodStart,
    ...temp,
    ...hum,
    readingsCount: Math.max(tempCount, humCount),
  };
}

async function summary(req, res) {
  try {
    const { from, to, roomId, espId, port, granularity, timezone } = req.query;

    const end = to ? new Date(to) : new Date();
    if (Number.isNaN(end.getTime())) {
      return res.status(400).json({ error: "to inválido" });
    }

    const start = from ? new Date(from) : new Date(end - DEFAULT_WINDOW_MS);
    if (Number.isNaN(start.getTime())) {
      return res.status(400).json({ error: "from inválido" });
    }

    if (start >= end) {
      return res.status(400).json({ error: "from deve ser anterior a to" });
    }

    const requested = String(granularity ?? "auto");
    const unit =
      requested === "auto"
        ? end - start <= AUTO_HOUR_LIMIT_MS
          ? "hour"
          : "day"
        : requested;

    if (!GRANULARITIES[unit]) {
      return res.status(400).json({
        error: "granularity inválida. Use uma destas: hour, day, auto",
      });
    }

    const buckets = Math.ceil((end - start) / GRANULARITIES[unit]);

    if (buckets > MAX_BUCKETS) {
      return res.status(400).json({
        error: `O período pedido gera ${buckets} intervalos (máximo ${MAX_BUCKETS}). Reduza a janela ou use granularity=day`,
      });
    }

    const filter = {};

    if (espId) {
      const parsedEspId = toBigInt(espId);

      if (parsedEspId === null) {
        return res.status(400).json({ error: "espId inválido" });
      }

      filter.espId = parsedEspId;
    }

    if (port !== undefined && port !== "") {
      const parsedPort = toPort(port);

      if (parsedPort === null) {
        return res.status(400).json({ error: "port inválida" });
      }

      filter.sensorPort = parsedPort;
    }

    if (roomId) {
      const parsedRoomId = toBigInt(roomId);

      if (parsedRoomId === null) {
        return res.status(400).json({ error: "roomId inválido" });
      }

      filter.roomId = parsedRoomId;
    }

    const tz = String(timezone ?? DEFAULT_TIMEZONE);

    const rows = await req.mongo.logs.summary({
      ...filter,
      from: start,
      to: end,
      unit,
      timezone: tz,
    });

    const roomNames = await loadRoomNames(
      req.db,
      rows.map((row) => row._id.roomId),
    );

    res.json({
      data: rows.map((row) => serializeBucket(row, roomNames)),
      meta: {
        granularity: unit,
        timezone: tz,
        from: start,
        to: end,
        buckets: rows.length,
      },
    });
  } catch (err) {
    return handleError(res, err);
  }
}

module.exports = { create, findAll, summary };
