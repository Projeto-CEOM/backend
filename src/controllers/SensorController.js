const { handleError } = require("../utils/handleError");
const { requireFields } = require("../utils/requiredFields");
const { parsePagination, paginated } = require("../utils/pagination");
const { toBigInt } = require("../utils/parseQuery");

const SORTABLE = {
  id: "id",
  identifier: "identifier",
  createdAt: "createdAt",
  roomName: "room.name",
};

function extractLimit(limits, type) {
  return limits.find((l) => l.type === type) ?? null;
}

function resolveLimits(sensorLimits, roomLimits) {
  const types = ["temperature", "humidity"];
  const resolved = {};

  for (const type of types) {
    const sensorLimit = extractLimit(sensorLimits, type);
    const roomLimit = extractLimit(roomLimits, type);
    const limit = sensorLimit ?? roomLimit;

    const key = type === "temperature" ? "temp" : "humidity";
    resolved[`${key}Min`] =
      limit?.minValue != null ? Number(limit.minValue) : null;
    resolved[`${key}Max`] =
      limit?.maxValue != null ? Number(limit.maxValue) : null;
  }

  return resolved;
}

function serialize(sensor) {
  const roomLimits = sensor.room?.limits ?? [];

  return {
    id: sensor.id.toString(),
    identifier: sensor.identifier,
    roomId: sensor.roomId ? sensor.roomId.toString() : null,
    roomName: sensor.room?.name ?? null,
    createdAt: sensor.createdAt,
    ...resolveLimits(sensor.limits, roomLimits),
  };
}

const sensorInclude = {
  limits: true,
  room: {
    include: {
      limits: { where: { sensorId: null } },
    },
  },
};

async function upsertSensorLimit(
  db,
  sensorId,
  roomId,
  type,
  minValue,
  maxValue,
) {
  const existing = await db.limit.findFirst({
    where: { sensorId, type },
  });

  if (existing) {
    await db.limit.update({
      where: { id: existing.id },
      data: { minValue, maxValue },
    });
  } else {
    await db.limit.create({
      data: { sensorId, roomId, type, minValue, maxValue },
    });
  }
}

async function create(req, res) {
  try {
    const { name, roomId, tempMin, tempMax, humidityMin, humidityMax } =
      req.body;

    if (!requireFields(res, req.body, ["name", "roomId"])) return;

    const parsedRoomId = toBigInt(roomId);

    if (parsedRoomId === null) {
      return res.status(400).json({ error: "roomId inválido" });
    }

    const room = await req.db.room.findUnique({
      where: { id: parsedRoomId },
      include: { limits: { where: { sensorId: null } } },
    });

    if (!room) {
      return res.status(404).json({ error: "Sala não encontrada" });
    }

    const roomTempLimit = extractLimit(room.limits, "temperature");
    const roomHumidityLimit = extractLimit(room.limits, "humidity");

    const sensorLimits = [];

    const tempChanged =
      (tempMin !== undefined &&
        Number(tempMin) !== Number(roomTempLimit?.minValue ?? null)) ||
      (tempMax !== undefined &&
        Number(tempMax) !== Number(roomTempLimit?.maxValue ?? null));

    const humidityChanged =
      (humidityMin !== undefined &&
        Number(humidityMin) !== Number(roomHumidityLimit?.minValue ?? null)) ||
      (humidityMax !== undefined &&
        Number(humidityMax) !== Number(roomHumidityLimit?.maxValue ?? null));

    if (tempChanged) {
      sensorLimits.push({
        roomId: room.id,
        type: "temperature",
        minValue: tempMin ?? roomTempLimit?.minValue ?? null,
        maxValue: tempMax ?? roomTempLimit?.maxValue ?? null,
      });
    }

    if (humidityChanged) {
      sensorLimits.push({
        roomId: room.id,
        type: "humidity",
        minValue: humidityMin ?? roomHumidityLimit?.minValue ?? null,
        maxValue: humidityMax ?? roomHumidityLimit?.maxValue ?? null,
      });
    }

    const sensor = await req.db.sensor.create({
      data: {
        identifier: name,
        roomId: room.id,
        limits: { create: sensorLimits },
      },
      include: sensorInclude,
    });

    res.status(201).json(serialize(sensor));
  } catch (err) {
    if (err.code === "P2002") {
      return res
        .status(409)
        .json({ error: "Já existe um sensor com esse nome" });
    }
    console.log("err: ", err);
    return handleError(res, err);
  }
}

async function findAll(req, res) {
  try {
    const paging = parsePagination(res, req.query, {
      sortable: SORTABLE,
      defaultSortBy: "identifier",
      defaultSortOrder: "asc",
    });
    if (!paging) return;

    const { roomId, q } = req.query;

    const where = {};

    if (roomId) {
      const parsedRoomId = toBigInt(roomId);

      if (parsedRoomId === null) {
        return res.status(400).json({ error: "roomId inválido" });
      }

      where.roomId = parsedRoomId;
    }

    if (q) where.identifier = { contains: q, mode: "insensitive" };

    const [sensors, total] = await Promise.all([
      req.db.sensor.findMany({
        where,
        include: sensorInclude,
        orderBy: paging.orderBy,
        skip: paging.skip,
        take: paging.take,
      }),
      req.db.sensor.count({ where }),
    ]);

    res.json(paginated(sensors.map(serialize), total, paging));
  } catch (err) {
    return handleError(res, err);
  }
}

async function findById(req, res) {
  try {
    const sensorId = toBigInt(req.params.id);

    if (sensorId === null) {
      return res.status(400).json({ error: "id inválido" });
    }

    const sensor = await req.db.sensor.findUnique({
      where: { id: sensorId },
      include: sensorInclude,
    });

    if (!sensor) {
      return res.status(404).json({ error: "Sensor não encontrado" });
    }

    res.json(serialize(sensor));
  } catch (err) {
    return handleError(res, err);
  }
}

async function findByRoom(req, res) {
  try {
    const roomId = toBigInt(req.params.roomId);

    if (roomId === null) {
      return res.status(400).json({ error: "roomId inválido" });
    }

    const paging = parsePagination(res, req.query, {
      sortable: SORTABLE,
      defaultSortBy: "identifier",
      defaultSortOrder: "asc",
    });
    if (!paging) return;

    const room = await req.db.room.findUnique({ where: { id: roomId } });

    if (!room) {
      return res.status(404).json({ error: "Sala não encontrada" });
    }

    const where = { roomId };

    const [sensors, total] = await Promise.all([
      req.db.sensor.findMany({
        where,
        include: sensorInclude,
        orderBy: paging.orderBy,
        skip: paging.skip,
        take: paging.take,
      }),
      req.db.sensor.count({ where }),
    ]);

    res.json(paginated(sensors.map(serialize), total, paging));
  } catch (err) {
    return handleError(res, err);
  }
}

async function update(req, res) {
  try {
    const sensorId = toBigInt(req.params.id);

    if (sensorId === null) {
      return res.status(400).json({ error: "id inválido" });
    }

    const { name, roomId, tempMin, tempMax, humidityMin, humidityMax } =
      req.body;

    const existingSensor = await req.db.sensor.findUnique({
      where: { id: sensorId },
    });
    if (!existingSensor) {
      return res.status(404).json({ error: "Sensor não encontrado" });
    }

    const finalRoomId =
      roomId !== undefined ? toBigInt(roomId) : existingSensor.roomId;

    if (roomId !== undefined && finalRoomId === null) {
      return res.status(400).json({ error: "roomId inválido" });
    }

    await req.db.sensor.update({
      where: { id: sensorId },
      data: {
        ...(name !== undefined && { identifier: name }),
        ...(roomId !== undefined && { roomId: finalRoomId }),
      },
    });

    const room = finalRoomId
      ? await req.db.room.findUnique({
          where: { id: finalRoomId },
          include: { limits: { where: { sensorId: null } } },
        })
      : null;

    const roomTempLimit = room
      ? extractLimit(room.limits, "temperature")
      : null;
    const roomHumidityLimit = room
      ? extractLimit(room.limits, "humidity")
      : null;

    const tempChanged =
      (tempMin !== undefined &&
        Number(tempMin) !== Number(roomTempLimit?.minValue ?? null)) ||
      (tempMax !== undefined &&
        Number(tempMax) !== Number(roomTempLimit?.maxValue ?? null));

    const humidityChanged =
      (humidityMin !== undefined &&
        Number(humidityMin) !== Number(roomHumidityLimit?.minValue ?? null)) ||
      (humidityMax !== undefined &&
        Number(humidityMax) !== Number(roomHumidityLimit?.maxValue ?? null));

    if (tempChanged) {
      await upsertSensorLimit(
        req.db,
        sensorId,
        finalRoomId,
        "temperature",
        tempMin,
        tempMax,
      );
    }

    if (humidityChanged) {
      await upsertSensorLimit(
        req.db,
        sensorId,
        finalRoomId,
        "humidity",
        humidityMin,
        humidityMax,
      );
    }

    const sensor = await req.db.sensor.findUnique({
      where: { id: sensorId },
      include: sensorInclude,
    });

    res.json(serialize(sensor));
  } catch (err) {
    if (err.code === "P2002") {
      return res
        .status(409)
        .json({ error: "Já existe um sensor com esse nome" });
    }
    if (err.code === "P2025") {
      return res.status(404).json({ error: "Sensor não encontrado" });
    }
    console.log("err: ", err);
    return handleError(res, err);
  }
}

async function remove(req, res) {
  try {
    const sensorId = toBigInt(req.params.id);

    if (sensorId === null) {
      return res.status(400).json({ error: "id inválido" });
    }

    await req.db.sensor.delete({ where: { id: sensorId } });

    await Promise.all([
      req.mongo.logs.deleteBySensor(sensorId),
      req.mongo.alerts.detachSensor(sensorId),
    ]);

    res.status(200).json({ message: "Sensor removido com sucesso" });
  } catch (err) {
    if (err.code === "P2025") {
      return res.status(404).json({ error: "Sensor não encontrado" });
    }
    return handleError(res, err);
  }
}

module.exports = { create, findAll, findById, findByRoom, update, remove };
