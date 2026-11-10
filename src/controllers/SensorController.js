const { handleError } = require("../utils/handleError");
const { requireFields } = require("../utils/requiredFields");
const { parsePagination, paginated } = require("../utils/pagination");
const { toBigInt, toPort } = require("../utils/parseQuery");
const {
  resolveLimits,
  changedLimitTypes,
  buildLimitData,
  upsertLimit,
} = require("../utils/limitOverrides");

const SORTABLE = {
  espId: "espId",
  port: "port",
  enabled: "enabled",
  createdAt: "createdAt",
  roomName: "room.name",
};

// Sensor = porta de um ESP; a chave é (espId, port).
function serialize(sensor) {
  return {
    espId: sensor.espId.toString(),
    port: sensor.port,
    enabled: sensor.enabled,
    roomId: sensor.roomId ? sensor.roomId.toString() : null,
    roomName: sensor.room?.name ?? null,
    createdAt: sensor.createdAt,
    ...resolveLimits(sensor.limits, sensor.esp?.limits, sensor.room?.limits),
  };
}

const sensorInclude = {
  limits: true,
  esp: { include: { limits: { where: { sensorPort: null } } } },
  room: { include: { limits: { where: { espId: null } } } },
};

// Lê :espId/:port da rota. Responde 400 e devolve null se forem inválidos.
function parseSensorKey(res, params) {
  const espId = toBigInt(params.espId);
  if (espId === null) {
    res.status(400).json({ error: "espId inválido" });
    return null;
  }

  const port = toPort(params.port);
  if (port === null) {
    res.status(400).json({ error: "port inválida" });
    return null;
  }

  return { espId, port };
}

function findRoomWithLimits(db, roomId) {
  return db.room.findUnique({
    where: { id: roomId },
    include: { limits: { where: { espId: null } } },
  });
}

async function create(req, res) {
  try {
    const { espId, port, roomId, enabled } = req.body;

    if (!requireFields(res, req.body, ["espId", "port"])) return;

    const parsedEspId = toBigInt(espId);
    if (parsedEspId === null) {
      return res.status(400).json({ error: "espId inválido" });
    }

    const parsedPort = toPort(port);
    if (parsedPort === null) {
      return res.status(400).json({ error: "port inválida" });
    }

    if (enabled !== undefined && typeof enabled !== "boolean") {
      return res.status(400).json({ error: "enabled deve ser booleano" });
    }

    const esp = await req.db.esp.findUnique({
      where: { id: parsedEspId },
      include: { limits: { where: { sensorPort: null } } },
    });

    if (!esp) {
      return res.status(404).json({ error: "ESP não encontrado" });
    }

    // Sem roomId explícito, o sensor fica na sala do ESP.
    let finalRoomId = esp.roomId;

    if (roomId !== undefined && roomId !== null) {
      finalRoomId = toBigInt(roomId);
      if (finalRoomId === null) {
        return res.status(400).json({ error: "roomId inválido" });
      }
    }

    const room = finalRoomId
      ? await findRoomWithLimits(req.db, finalRoomId)
      : null;

    if (finalRoomId && !room) {
      return res.status(404).json({ error: "Sala não encontrada" });
    }

    const inherited = [esp.limits, room?.limits];
    const sensorLimits = changedLimitTypes(req.body, inherited).map((type) =>
      buildLimitData(req.body, type, inherited),
    );

    const sensor = await req.db.sensor.create({
      data: {
        espId: esp.id,
        port: parsedPort,
        roomId: finalRoomId,
        ...(enabled !== undefined && { enabled }),
        limits: { create: sensorLimits },
      },
      include: sensorInclude,
    });

    res.status(201).json(serialize(sensor));
  } catch (err) {
    if (err.code === "P2002") {
      return res
        .status(409)
        .json({ error: "Já existe um sensor nessa porta do ESP" });
    }
    console.log("err: ", err);
    return handleError(res, err);
  }
}

async function findAll(req, res) {
  try {
    const paging = parsePagination(res, req.query, {
      sortable: SORTABLE,
      defaultSortBy: "espId",
      defaultSortOrder: "asc",
    });
    if (!paging) return;

    const { roomId, espId, enabled } = req.query;

    const where = {};

    if (roomId) {
      const parsedRoomId = toBigInt(roomId);

      if (parsedRoomId === null) {
        return res.status(400).json({ error: "roomId inválido" });
      }

      where.roomId = parsedRoomId;
    }

    if (espId) {
      const parsedEspId = toBigInt(espId);

      if (parsedEspId === null) {
        return res.status(400).json({ error: "espId inválido" });
      }

      where.espId = parsedEspId;
    }

    if (enabled !== undefined) {
      if (enabled !== "true" && enabled !== "false") {
        return res.status(400).json({ error: "enabled deve ser true ou false" });
      }

      where.enabled = enabled === "true";
    }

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
    const key = parseSensorKey(res, req.params);
    if (!key) return;

    const sensor = await req.db.sensor.findUnique({
      where: { espId_port: key },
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
      defaultSortBy: "espId",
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
    const key = parseSensorKey(res, req.params);
    if (!key) return;

    const { roomId, enabled } = req.body;

    if (enabled !== undefined && typeof enabled !== "boolean") {
      return res.status(400).json({ error: "enabled deve ser booleano" });
    }

    const existingSensor = await req.db.sensor.findUnique({
      where: { espId_port: key },
      include: { esp: { include: { limits: { where: { sensorPort: null } } } } },
    });
    if (!existingSensor) {
      return res.status(404).json({ error: "Sensor não encontrado" });
    }

    let finalRoomId = existingSensor.roomId;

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

    await req.db.sensor.update({
      where: { espId_port: key },
      data: {
        ...(roomId !== undefined && { roomId: finalRoomId }),
        ...(enabled !== undefined && { enabled }),
      },
    });

    const inherited = [existingSensor.esp.limits, room?.limits];

    for (const type of changedLimitTypes(req.body, inherited)) {
      await upsertLimit(
        req.db,
        { espId: key.espId, sensorPort: key.port },
        type,
        req.body,
      );
    }

    const sensor = await req.db.sensor.findUnique({
      where: { espId_port: key },
      include: sensorInclude,
    });

    res.json(serialize(sensor));
  } catch (err) {
    if (err.code === "P2025") {
      return res.status(404).json({ error: "Sensor não encontrado" });
    }
    console.log("err: ", err);
    return handleError(res, err);
  }
}

async function remove(req, res) {
  try {
    const key = parseSensorKey(res, req.params);
    if (!key) return;

    await req.db.sensor.delete({ where: { espId_port: key } });

    await Promise.all([
      req.mongo.logs.deleteBySensor({ espId: key.espId, sensorPort: key.port }),
      req.mongo.alerts.detachSensor({ espId: key.espId, sensorPort: key.port }),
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
