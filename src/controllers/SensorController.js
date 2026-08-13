const { prisma } = require("../services/ConnectDB");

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

async function upsertSensorLimit(sensorId, roomId, type, minValue, maxValue) {
  const existing = await prisma.limit.findFirst({
    where: { sensorId, type },
  });

  if (existing) {
    await prisma.limit.update({
      where: { id: existing.id },
      data: { minValue, maxValue },
    });
  } else {
    await prisma.limit.create({
      data: { sensorId, roomId, type, minValue, maxValue },
    });
  }
}

async function create(req, res) {
  try {
    const { name, roomId, tempMin, tempMax, humidityMin, humidityMax } =
      req.body;

    if (!name || !roomId) {
      return res.status(400).json({ error: "name e roomId são obrigatórios" });
    }

    const room = await prisma.room.findUnique({
      where: { id: BigInt(roomId) },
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

    const sensor = await prisma.sensor.create({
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
    res.status(500).json({ error: err.message });
  }
}

async function findAll(req, res) {
  try {
    const sensors = await prisma.sensor.findMany({ include: sensorInclude });
    res.json(sensors.map(serialize));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

async function findById(req, res) {
  try {
    const { id } = req.params;

    const sensor = await prisma.sensor.findUnique({
      where: { id: BigInt(id) },
      include: sensorInclude,
    });

    if (!sensor) {
      return res.status(404).json({ error: "Sensor não encontrado" });
    }

    res.json(serialize(sensor));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

async function findByRoom(req, res) {
  try {
    const { roomId } = req.params;

    const room = await prisma.room.findUnique({
      where: { id: BigInt(roomId) },
    });
    if (!room) {
      return res.status(404).json({ error: "Sala não encontrada" });
    }

    const sensors = await prisma.sensor.findMany({
      where: { roomId: BigInt(roomId) },
      include: sensorInclude,
    });

    res.json(sensors.map(serialize));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

async function update(req, res) {
  try {
    const { id } = req.params;
    const sensorId = BigInt(id);
    const { name, roomId, tempMin, tempMax, humidityMin, humidityMax } =
      req.body;

    const existingSensor = await prisma.sensor.findUnique({
      where: { id: sensorId },
    });
    if (!existingSensor) {
      return res.status(404).json({ error: "Sensor não encontrado" });
    }

    const finalRoomId =
      roomId !== undefined ? BigInt(roomId) : existingSensor.roomId;

    await prisma.sensor.update({
      where: { id: sensorId },
      data: {
        ...(name !== undefined && { identifier: name }),
        ...(roomId !== undefined && { roomId: finalRoomId }),
      },
    });

    const room = finalRoomId
      ? await prisma.room.findUnique({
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
        sensorId,
        finalRoomId,
        "temperature",
        tempMin,
        tempMax,
      );
    }

    if (humidityChanged) {
      await upsertSensorLimit(
        sensorId,
        finalRoomId,
        "humidity",
        humidityMin,
        humidityMax,
      );
    }

    const sensor = await prisma.sensor.findUnique({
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
    res.status(500).json({ error: err.message });
  }
}

async function remove(req, res) {
  try {
    const { id } = req.params;

    await prisma.sensor.delete({ where: { id: BigInt(id) } });

    res.status(200).json({ message: "Sensor removido com sucesso" });
  } catch (err) {
    if (err.code === "P2025") {
      return res.status(404).json({ error: "Sensor não encontrado" });
    }
    res.status(500).json({ error: err.message });
  }
}

module.exports = { create, findAll, findById, findByRoom, update, remove };
