const { handleError } = require("../utils/handleError");
const { toBigInt, toDateRange } = require("../utils/parseQuery");
const { parsePagination, paginated } = require("../utils/pagination");
const { decimalToNumber } = require("../utils/decimalToNumber");
const { evaluateReading } = require("../services/AlertService");

const VALUE_FIELDS = ["tempValue", "humValue", "co2Value"];

const SORTABLE = {
  id: "id",
  recordedAt: "recordedAt",
  tempValue: "tempValue",
  humValue: "humValue",
  co2Value: "co2Value",
  sensorIdentifier: "sensor.identifier",
};

const readingInclude = {
  sensor: { include: { room: true } },
};

function serialize(reading) {
  return {
    id: reading.id.toString(),
    sensorId: reading.sensorId.toString(),
    sensorIdentifier: reading.sensor?.identifier ?? null,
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
    const { sensorId, identifier, recordedAt } = req.body;

    if (sensorId === undefined && identifier === undefined) {
      return res
        .status(400)
        .json({ error: "Campos obrigatórios faltando: sensorId ou identifier" });
    }

    let sensor = null;

    if (sensorId !== undefined) {
      const parsedId = toBigInt(sensorId);

      if (parsedId === null) {
        return res.status(400).json({ error: "sensorId inválido" });
      }

      sensor = await req.db.sensor.findUnique({ where: { id: parsedId } });
    } else {
      sensor = await req.db.sensor.findUnique({ where: { identifier } });
    }

    if (!sensor) {
      return res.status(404).json({ error: "Sensor não encontrado" });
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
        sensorId: sensor.id,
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
    const { sensorId, roomId, from, to } = req.query;

    const paging = parsePagination(res, req.query, {
      sortable: SORTABLE,
      defaultSortBy: "recordedAt",
    });
    if (!paging) return;

    const where = {};

    if (sensorId) {
      const parsedSensorId = toBigInt(sensorId);

      if (parsedSensorId === null) {
        return res.status(400).json({ error: "sensorId inválido" });
      }

      where.sensorId = parsedSensorId;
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

module.exports = { create, findAll };
