const { prisma } = require("../services/connectDB");

function extractLimit(limits, type) {
  return limits.find((l) => l.type === type) ?? null;
}

function serialize(room) {
  const tempLimit = extractLimit(room.limits, "temperature");
  const humidityLimit = extractLimit(room.limits, "humidity");

  return {
    id: room.id.toString(),
    name: room.name,
    description: room.description,
    createdAt: room.createdAt,
    tempMin:
      tempLimit?.minValue !== undefined && tempLimit?.minValue !== null
        ? Number(tempLimit.minValue)
        : null,
    tempMax:
      tempLimit?.maxValue !== undefined && tempLimit?.maxValue !== null
        ? Number(tempLimit.maxValue)
        : null,
    humidityMin:
      humidityLimit?.minValue !== undefined && humidityLimit?.minValue !== null
        ? Number(humidityLimit.minValue)
        : null,
    humidityMax:
      humidityLimit?.maxValue !== undefined && humidityLimit?.maxValue !== null
        ? Number(humidityLimit.maxValue)
        : null,
  };
}

async function create(req, res) {
  try {
    const { name, description, tempMin, tempMax, humidityMin, humidityMax } =
      req.body;

    const limits = [];

    if (tempMin !== undefined || tempMax !== undefined) {
      limits.push({
        type: "temperature",
        minValue: tempMin,
        maxValue: tempMax,
      });
    }

    if (humidityMin !== undefined || humidityMax !== undefined) {
      limits.push({
        type: "humidity",
        minValue: humidityMin,
        maxValue: humidityMax,
      });
    }

    const room = await prisma.room.create({
      data: {
        name,
        description,
        limits: {
          create: limits,
        },
      },
      include: { limits: true },
    });

    res.status(201).json(serialize(room));
  } catch (err) {
    console.log("err: ", err);
    res.status(500).json({ error: err.message });
  }
}

async function getRoomAndLimits(req, res) {
  try {
    const rooms = await prisma.room.findMany({
      include: {
        limits: {
          where: { sensorId: null },
        },
      },
    });

    res.status(200).json(rooms.map(serialize));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

async function findLimitByRoom(req, res) {
  try {
    const { id } = req.params;

    const room = await prisma.room.findUnique({
      where: { id: BigInt(id) },
      include: {
        limits: { where: { sensorId: null } },
      },
    });

    if (!room) {
      return res.status(404).json({ error: "Sala não encontrada" });
    }

    res.json(serialize(room));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

async function upsertLimit(roomId, type, minValue, maxValue) {
  const existing = await prisma.limit.findFirst({
    where: { roomId, type, sensorId: null },
  });

  if (existing) {
    await prisma.limit.update({
      where: { id: existing.id },
      data: { minValue, maxValue },
    });
  } else {
    await prisma.limit.create({
      data: { roomId, type, minValue, maxValue },
    });
  }
}

async function update(req, res) {
  try {
    const { id } = req.params;
    const roomId = BigInt(id);
    const { name, description, tempMin, tempMax, humidityMin, humidityMax } =
      req.body;

    const existingRoom = await prisma.room.findUnique({
      where: { id: roomId },
    });

    if (!existingRoom) {
      return res.status(404).json({ error: "Sala não encontrada" });
    }

    await prisma.room.update({
      where: { id: roomId },
      data: {
        ...(name !== undefined && { name }),
        ...(description !== undefined && { description }),
      },
    });

    if (tempMin !== undefined || tempMax !== undefined) {
      await upsertLimit(roomId, "temperature", tempMin, tempMax);
    }

    if (humidityMin !== undefined || humidityMax !== undefined) {
      await upsertLimit(roomId, "humidity", humidityMin, humidityMax);
    }

    const room = await prisma.room.findUnique({
      where: { id: roomId },
      include: { limits: { where: { sensorId: null } } },
    });

    res.json(serialize(room));
  } catch (err) {
    console.log("err: ", err);
    res.status(500).json({ error: err.message });
  }
}

async function remove(req, res) {
  try {
    const { id } = req.params;
    const roomId = BigInt(id);

    await prisma.$transaction(async (tx) => {
      await tx.limit.deleteMany({
        where: { roomId, sensorId: null },
      });
      await tx.room.delete({ where: { id: roomId } });
    });

    res.status(200).json({ message: "Sala removida com sucesso" });
  } catch (err) {
    if (err.code === "P2025") {
      return res.status(404).json({ error: "Sala não encontrada" });
    }
    res.status(500).json({ error: err.message });
  }
}

module.exports = { create, getRoomAndLimits, findLimitByRoom, update, remove };
