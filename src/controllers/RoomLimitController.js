const { nullifyNonNumber } = require("../utils/nullifyNonNumber");
const { handleError } = require("../utils/handleError");
const { requireFields } = require("../utils/requiredFields");
const { parsePagination, paginated } = require("../utils/pagination");
const { toBigInt } = require("../utils/parseQuery");

const SORTABLE = ["id", "name", "createdAt"];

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
    tempMin: nullifyNonNumber(tempLimit?.minValue),
    tempMax: nullifyNonNumber(tempLimit?.maxValue),
    humidityMin: nullifyNonNumber(humidityLimit?.minValue),
    humidityMax: nullifyNonNumber(humidityLimit?.maxValue),
  };
}

async function create(req, res) {
  try {
    const { name, description, tempMin, tempMax, humidityMin, humidityMax } =
      req.body;

    if (!requireFields(res, req.body, ["name"])) return;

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

    const room = await req.db.room.create({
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
    return handleError(res, err);
  }
}

async function getRoomAndLimits(req, res) {
  try {
    const paging = parsePagination(res, req.query, {
      sortable: SORTABLE,
      defaultSortBy: "name",
      defaultSortOrder: "asc",
    });
    if (!paging) return;

    const { q } = req.query;

    const where = q ? { name: { contains: q, mode: "insensitive" } } : {};

    const [rooms, total] = await Promise.all([
      req.db.room.findMany({
        where,
        include: {
          limits: {
            where: { sensorId: null },
          },
        },
        orderBy: paging.orderBy,
        skip: paging.skip,
        take: paging.take,
      }),
      req.db.room.count({ where }),
    ]);

    res.status(200).json(paginated(rooms.map(serialize), total, paging));
  } catch (err) {
    return handleError(res, err);
  }
}

async function findLimitByRoom(req, res) {
  try {
    const roomId = toBigInt(req.params.id);

    if (roomId === null) {
      return res.status(400).json({ error: "id inválido" });
    }

    const room = await req.db.room.findUnique({
      where: { id: roomId },
      include: {
        limits: { where: { sensorId: null } },
      },
    });

    if (!room) {
      return res.status(404).json({ error: "Sala não encontrada" });
    }

    res.json(serialize(room));
  } catch (err) {
    return handleError(res, err);
  }
}

async function upsertLimit(db, roomId, type, minValue, maxValue) {
  const existing = await db.limit.findFirst({
    where: { roomId, type, sensorId: null },
  });

  if (existing) {
    await db.limit.update({
      where: { id: existing.id },
      data: { minValue, maxValue },
    });
  } else {
    await db.limit.create({
      data: { roomId, type, minValue, maxValue },
    });
  }
}

async function update(req, res) {
  try {
    const roomId = toBigInt(req.params.id);

    if (roomId === null) {
      return res.status(400).json({ error: "id inválido" });
    }

    const { name, description, tempMin, tempMax, humidityMin, humidityMax } =
      req.body;

    const existingRoom = await req.db.room.findUnique({
      where: { id: roomId },
    });

    if (!existingRoom) {
      return res.status(404).json({ error: "Sala não encontrada" });
    }

    await req.db.room.update({
      where: { id: roomId },
      data: {
        ...(name !== undefined && { name }),
        ...(description !== undefined && { description }),
      },
    });

    if (tempMin !== undefined || tempMax !== undefined) {
      await upsertLimit(req.db, roomId, "temperature", tempMin, tempMax);
    }

    if (humidityMin !== undefined || humidityMax !== undefined) {
      await upsertLimit(req.db, roomId, "humidity", humidityMin, humidityMax);
    }

    const room = await req.db.room.findUnique({
      where: { id: roomId },
      include: { limits: { where: { sensorId: null } } },
    });

    res.json(serialize(room));
  } catch (err) {
    console.log("err: ", err);
    return handleError(res, err);
  }
}

async function remove(req, res) {
  try {
    const roomId = toBigInt(req.params.id);

    if (roomId === null) {
      return res.status(400).json({ error: "id inválido" });
    }

    await req.db.$transaction(async (tx) => {
      await tx.limit.deleteMany({
        where: { roomId, sensorId: null },
      });
      await tx.room.delete({ where: { id: roomId } });
    });

    await req.mongo.alerts.deleteByRoom(roomId);

    res.status(200).json({ message: "Sala removida com sucesso" });
  } catch (err) {
    if (err.code === "P2025") {
      return res.status(404).json({ error: "Sala não encontrada" });
    }
    return handleError(res, err);
  }
}

module.exports = { create, getRoomAndLimits, findLimitByRoom, update, remove };
