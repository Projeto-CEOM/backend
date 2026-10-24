const { handleError } = require("../utils/handleError");
const { toBigInt, toPort, toDateRange } = require("../utils/parseQuery");
const { decimalToNumber } = require("../utils/decimalToNumber");
const { parsePagination, paginated } = require("../utils/pagination");

const alertInclude = {
  room: true,
  sensor: true,
};

const SORTABLE = {
  id: "id",
  triggeredAt: "triggeredAt",
  alertType: "alertType",
  value: "value",
  roomName: "room.name",
};

function serialize(alert) {
  return {
    id: alert.id.toString(),
    roomId: alert.roomId.toString(),
    roomName: alert.room?.name ?? null,
    espId: alert.espId ? alert.espId.toString() : null,
    sensorPort: alert.sensorPort,
    alertType: alert.alertType,
    value: decimalToNumber(alert.value),
    message: alert.message,
    triggeredAt: alert.triggeredAt,
  };
}

async function findAll(req, res) {
  try {
    const { roomId, espId, port, type, alertType, from, to } = req.query;
    const paging = parsePagination(res, req.query, {
      sortable: SORTABLE,
      defaultSortBy: "triggeredAt",
      maxPageSize: 20000,
    });
    if (!paging) return;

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

    if (port !== undefined && port !== "") {
      const parsedPort = toPort(port);

      if (parsedPort === null) {
        return res.status(400).json({ error: "port inválida" });
      }

      where.sensorPort = parsedPort;
    }

    if (alertType) {
      where.alertType = alertType;
    } else if (type) {
      where.alertType = { startsWith: `${type}_` };
    }

    const triggeredAt = toDateRange(from, to);
    if (triggeredAt) where.triggeredAt = triggeredAt;

    const [alerts, total] = await Promise.all([
      req.db.alertLog.findMany({
        where,
        include: alertInclude,
        orderBy: paging.orderBy,
        skip: paging.skip,
        take: paging.take,
      }),
      req.db.alertLog.count({ where }),
    ]);

    res.json(paginated(alerts.map(serialize), total, paging));
  } catch (err) {
    return handleError(res, err);
  }
}

async function findById(req, res) {
  try {
    const { id } = req.params;
    const alertId = toBigInt(id);

    if (alertId === null) {
      return res.status(400).json({ error: "id inválido" });
    }

    const alert = await req.db.alertLog.findUnique({
      where: { id: alertId },
      include: alertInclude,
    });

    if (!alert) {
      return res.status(404).json({ error: "Alerta não encontrado" });
    }

    res.json(serialize(alert));
  } catch (err) {
    return handleError(res, err);
  }
}

module.exports = { findAll, findById };
