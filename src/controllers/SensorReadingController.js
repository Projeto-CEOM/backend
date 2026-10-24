const { handleError } = require("../utils/handleError");
const { toBigInt, toPort, toDateRange } = require("../utils/parseQuery");
const { requireFields } = require("../utils/requiredFields");
const { parsePagination, paginated } = require("../utils/pagination");
const { decimalToNumber } = require("../utils/decimalToNumber");
const { isValidSlug } = require("../utils/tenantSlug");
const { evaluateReading } = require("../services/AlertService");

const VALUE_FIELDS = ["tempValue", "humValue", "co2Value"];

const SORTABLE = {
  id: "id",
  recordedAt: "recordedAt",
  tempValue: "tempValue",
  humValue: "humValue",
  co2Value: "co2Value",
  espId: "espId",
  sensorPort: "sensorPort",
};

const readingInclude = {
  sensor: { include: { room: true } },
};

function serialize(reading) {
  return {
    id: reading.id.toString(),
    espId: reading.espId.toString(),
    sensorPort: reading.sensorPort,
    roomId: reading.sensor?.roomId ? reading.sensor.roomId.toString() : null,
    roomName: reading.sensor?.room?.name ?? null,
    tempValue: decimalToNumber(reading.tempValue),
    humValue: decimalToNumber(reading.humValue),
    co2Value: decimalToNumber(reading.co2Value),
    recordedAt: reading.recordedAt,
  };
}

function serializeAlert(alert) {
  return {
    id: alert.id.toString(),
    alertType: alert.alertType,
    value: decimalToNumber(alert.value),
    message: alert.message,
    triggeredAt: alert.triggeredAt,
  };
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
    });

    if (!sensor) {
      return res.status(404).json({ error: "Sensor não encontrado" });
    }

    if (!sensor.enabled) {
      return res.status(409).json({ error: "Sensor desabilitado" });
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

    const reading = await req.db.sensorReading.create({
      data: {
        espId: sensor.espId,
        sensorPort: sensor.port,
        ...values,
        ...(parsedRecordedAt && { recordedAt: parsedRecordedAt }),
      },
      include: readingInclude,
    });

    let alerts = [];

    try {
      alerts = await evaluateReading(req.db, reading, reading.sensor);
    } catch (err) {
      console.error("Falha ao avaliar alertas da leitura:", err.message);
    }

    res.status(201).json({
      ...serialize(reading),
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

    const where = {};

    if (espId) {
      const parsedEspId = toBigInt(espId);

      if (parsedEspId === null) {
        return res.status(400).json({ error: "espId inválido" });
      }

      where.espId = parsedEspId;
    }

    if (port !== undefined && port !== "") {
      const parsedPort = toPort(port);

      if (parsedPort === null) {
        return res.status(400).json({ error: "port inválida" });
      }

      where.sensorPort = parsedPort;
    }

    if (roomId) {
      const parsedRoomId = toBigInt(roomId);

      if (parsedRoomId === null) {
        return res.status(400).json({ error: "roomId inválido" });
      }

      where.sensor = { roomId: parsedRoomId };
    }

    const recordedAt = toDateRange(from, to);
    if (recordedAt) where.recordedAt = recordedAt;

    const [readings, total] = await Promise.all([
      req.db.sensorReading.findMany({
        where,
        include: readingInclude,
        orderBy: paging.orderBy,
        skip: paging.skip,
        take: paging.take,
      }),
      req.db.sensorReading.count({ where }),
    ]);

    res.json(paginated(readings.map(serialize), total, paging));
  } catch (err) {
    return handleError(res, err);
  }
}

const GRANULARITIES = { hour: 3_600_000, day: 86_400_000 };
const DEFAULT_TIMEZONE = "America/Sao_Paulo";
const DEFAULT_WINDOW_MS = 30 * 86_400_000;
const MAX_BUCKETS = 5000;
const AUTO_HOUR_LIMIT_MS = 14 * 86_400_000;

function qualifiedFrom(schema) {
  if (!isValidSlug(schema)) return null;

  return `"${schema}".sensor_readings sr
     JOIN "${schema}".sensors s
       ON s.esp_id = sr.esp_id AND s.port = sr.sensor_port
     LEFT JOIN "${schema}".rooms r ON r.id = s.room_id`;
}

function serializeBucket(row) {
  const tempCount = Number(row.temp_count ?? 0);
  const humCount = Number(row.hum_count ?? 0);

  return {
    espId: row.esp_id === null ? null : String(row.esp_id),
    sensorPort: row.sensor_port ?? null,
    roomId: row.room_id === null ? null : String(row.room_id),
    roomName: row.room_name ?? null,
    periodStart: row.period_start,

    tempCount,
    tempSum: decimalToNumber(row.temp_sum),
    tempSumSq: decimalToNumber(row.temp_sum_sq),
    tempMin: decimalToNumber(row.temp_min),
    tempMax: decimalToNumber(row.temp_max),
    avgTemp: decimalToNumber(row.avg_temp),

    humCount,
    humSum: decimalToNumber(row.hum_sum),
    humSumSq: decimalToNumber(row.hum_sum_sq),
    humMin: decimalToNumber(row.hum_min),
    humMax: decimalToNumber(row.hum_max),
    avgHum: decimalToNumber(row.avg_hum),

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
      return res
        .status(400)
        .json({
          error: "granularity inválida. Use uma destas: hour, day, auto",
        });
    }

    const buckets = Math.ceil((end - start) / GRANULARITIES[unit]);

    if (buckets > MAX_BUCKETS) {
      return res.status(400).json({
        error: `O período pedido gera ${buckets} intervalos (máximo ${MAX_BUCKETS}). Reduza a janela ou use granularity=day`,
      });
    }

    const source = qualifiedFrom(req.tenant.schema);
    if (!source) {
      return res.status(400).json({ error: "Schema de tenant inválido" });
    }

    const filters = ["sr.recorded_at >= $3", "sr.recorded_at < $4"];
    const params = [unit, String(timezone ?? DEFAULT_TIMEZONE), start, end];

    if (espId) {
      const parsedEspId = toBigInt(espId);

      if (parsedEspId === null) {
        return res.status(400).json({ error: "espId inválido" });
      }

      params.push(parsedEspId);
      filters.push(`s.esp_id = $${params.length}`);
    }

    if (port !== undefined && port !== "") {
      const parsedPort = toPort(port);

      if (parsedPort === null) {
        return res.status(400).json({ error: "port inválida" });
      }

      params.push(parsedPort);
      filters.push(`s.port = $${params.length}`);
    }

    if (roomId) {
      const parsedRoomId = toBigInt(roomId);

      if (parsedRoomId === null) {
        return res.status(400).json({ error: "roomId inválido" });
      }

      params.push(parsedRoomId);
      filters.push(`s.room_id = $${params.length}`);
    }

    const sql = `
      SELECT
        s.esp_id     AS esp_id,
        s.port       AS sensor_port,
        s.room_id    AS room_id,
        r.name       AS room_name,
        (date_trunc($1, sr.recorded_at AT TIME ZONE $2) AT TIME ZONE $2) AS period_start,

        count(sr.temp_value)                    AS temp_count,
        sum(sr.temp_value)                      AS temp_sum,
        sum(sr.temp_value * sr.temp_value)      AS temp_sum_sq,
        min(sr.temp_value)                      AS temp_min,
        max(sr.temp_value)                      AS temp_max,
        avg(sr.temp_value)                      AS avg_temp,

        count(sr.hum_value)                     AS hum_count,
        sum(sr.hum_value)                       AS hum_sum,
        sum(sr.hum_value * sr.hum_value)        AS hum_sum_sq,
        min(sr.hum_value)                       AS hum_min,
        max(sr.hum_value)                       AS hum_max,
        avg(sr.hum_value)                       AS avg_hum
      FROM ${source}
      WHERE ${filters.join(" AND ")}
      GROUP BY 1, 2, 3, 4, 5
      ORDER BY 5 ASC, 1 ASC, 2 ASC
    `;

    const rows = await req.db.$queryRawUnsafe(sql, ...params);

    res.json({
      data: rows.map(serializeBucket),
      meta: {
        granularity: unit,
        timezone: String(timezone ?? DEFAULT_TIMEZONE),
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
