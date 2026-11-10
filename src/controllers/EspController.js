const { handleError } = require("../utils/handleError");
const { parsePagination, paginated } = require("../utils/pagination");
const { toBigInt } = require("../utils/parseQuery");
const {
  resolveLimits,
  changedLimitTypes,
  buildLimitData,
  upsertLimit,
} = require("../utils/limitOverrides");

const SORTABLE = {
  id: "id",
  createdAt: "createdAt",
  roomName: "room.name",
};

function serialize(esp) {
  return {
    id: esp.id.toString(),
    roomId: esp.roomId ? esp.roomId.toString() : null,
    roomName: esp.room?.name ?? null,
    createdAt: esp.createdAt,
    sensors: (esp.sensors ?? []).map((sensor) => ({
      port: sensor.port,
      enabled: sensor.enabled,
    })),
    ...resolveLimits(esp.limits, esp.room?.limits),
  };
}

const espInclude = {
  limits: { where: { sensorPort: null } },
  room: { include: { limits: { where: { espId: null } } } },
  sensors: { orderBy: { port: "asc" } },
};

function findRoomWithLimits(db, roomId) {
  return db.room.findUnique({
    where: { id: roomId },
    include: { limits: { where: { espId: null } } },
  });
}

async function create(req, res) {
  try {
    const { roomId } = req.body;

    let parsedRoomId = null;

    if (roomId !== undefined && roomId !== null) {
      parsedRoomId = toBigInt(roomId);
      if (parsedRoomId === null) {
        return res.status(400).json({ error: "roomId inválido" });
      }
    }

    const room = parsedRoomId
      ? await findRoomWithLimits(req.db, parsedRoomId)
      : null;

    if (parsedRoomId && !room) {
      return res.status(404).json({ error: "Sala não encontrada" });
    }

    const inherited = [room?.limits];
    const espLimits = changedLimitTypes(req.body, inherited).map((type) =>
      buildLimitData(req.body, type, inherited),
    );

    const esp = await req.db.esp.create({
      data: {
        roomId: parsedRoomId,
        limits: { create: espLimits },
      },
      include: espInclude,
    });

    res.status(201).json(serialize(esp));
  } catch (err) {
    console.log("err: ", err);
    return handleError(res, err);
  }
}

async function findAll(req, res) {
  try {
    const paging = parsePagination(res, req.query, {
      sortable: SORTABLE,
      defaultSortBy: "id",
      defaultSortOrder: "asc",
    });
    if (!paging) return;

    const { roomId } = req.query;

    const where = {};

    if (roomId) {
      const parsedRoomId = toBigInt(roomId);

      if (parsedRoomId === null) {
        return res.status(400).json({ error: "roomId inválido" });
      }

      where.roomId = parsedRoomId;
    }

    const [esps, total] = await Promise.all([
      req.db.esp.findMany({
        where,
        include: espInclude,
        orderBy: paging.orderBy,
        skip: paging.skip,
        take: paging.take,
      }),
      req.db.esp.count({ where }),
    ]);

    res.json(paginated(esps.map(serialize), total, paging));
  } catch (err) {
    return handleError(res, err);
  }
}

async function findById(req, res) {
  try {
    const espId = toBigInt(req.params.id);

    if (espId === null) {
      return res.status(400).json({ error: "id inválido" });
    }

    const esp = await req.db.esp.findUnique({
      where: { id: espId },
      include: espInclude,
    });

    if (!esp) {
      return res.status(404).json({ error: "ESP não encontrado" });
    }

    res.json(serialize(esp));
  } catch (err) {
    return handleError(res, err);
  }
}

async function update(req, res) {
  try {
    const espId = toBigInt(req.params.id);

    if (espId === null) {
      return res.status(400).json({ error: "id inválido" });
    }

    const { roomId } = req.body;

    const existingEsp = await req.db.esp.findUnique({ where: { id: espId } });

    if (!existingEsp) {
      return res.status(404).json({ error: "ESP não encontrado" });
    }

    let finalRoomId = existingEsp.roomId;

    if (roomId !== undefined) {
      finalRoomId = roomId === null ? null : toBigInt(roomId);

      if (roomId !== null && finalRoomId === null) {
        return res.status(400).json({ error: "roomId inválido" });
      }
    }

    const room = finalRoomId
      ? await findRoomWithLimits(req.db, finalRoomId)
      : null;

    if (finalRoomId && !room) {
      return res.status(404).json({ error: "Sala não encontrada" });
    }

    if (roomId !== undefined) {
      // Sensores que estavam na sala do ESP acompanham a mudança; os que
      // foram colocados em outra sala de propósito ficam onde estão.
      await req.db.$transaction([
        req.db.esp.update({
          where: { id: espId },
          data: { roomId: finalRoomId },
        }),
        req.db.sensor.updateMany({
          where: { espId, roomId: existingEsp.roomId },
          data: { roomId: finalRoomId },
        }),
      ]);
    }

    for (const type of changedLimitTypes(req.body, [room?.limits])) {
      await upsertLimit(req.db, { espId, sensorPort: null }, type, req.body);
    }

    const esp = await req.db.esp.findUnique({
      where: { id: espId },
      include: espInclude,
    });

    res.json(serialize(esp));
  } catch (err) {
    if (err.code === "P2025") {
      return res.status(404).json({ error: "ESP não encontrado" });
    }
    console.log("err: ", err);
    return handleError(res, err);
  }
}

// Apaga o ESP e, em cascata, os sensores dele com leituras e limites.
async function remove(req, res) {
  try {
    const espId = toBigInt(req.params.id);

    if (espId === null) {
      return res.status(400).json({ error: "id inválido" });
    }

    await req.db.esp.delete({ where: { id: espId } });

    await Promise.all([
      req.mongo.logs.deleteByEsp(espId),
      req.mongo.alerts.detachEsp(espId),
    ]);

    res.status(200).json({ message: "ESP removido com sucesso" });
  } catch (err) {
    if (err.code === "P2025") {
      return res.status(404).json({ error: "ESP não encontrado" });
    }
    return handleError(res, err);
  }
}

module.exports = { create, findAll, findById, update, remove };
