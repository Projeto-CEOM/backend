const { prisma } = require("../services/ConnectDB");
const { handleError } = require("../utils/handleError");
const { toBigInt, toDateRange, toLimit } = require("../utils/parseQuery");
const { decimalToNumber } = require("../utils/decimalToNumber");

const alertInclude = {
  room: true,
  sensor: true,
};

function serialize(alert) {
  return {
    id: alert.id.toString(),
    roomId: alert.roomId.toString(),
    roomName: alert.room?.name ?? null,
    sensorId: alert.sensorId ? alert.sensorId.toString() : null,
    sensorIdentifier: alert.sensor?.identifier ?? null,
    alertType: alert.alertType,
    value: decimalToNumber(alert.value),
    message: alert.message,
    triggeredAt: alert.triggeredAt,
  };
}

async function findAll(req, res) {
  try {
    const { roomId, sensorId, type, alertType, from, to, limit } = req.query;

    const where = {};

    if (roomId) {
      const parsedRoomId = toBigInt(roomId);

      if (parsedRoomId === null) {
        return res.status(400).json({ error: "roomId inválido" });
      }

      where.roomId = parsedRoomId;
    }

    if (sensorId) {
      const parsedSensorId = toBigInt(sensorId);

      if (parsedSensorId === null) {
        return res.status(400).json({ error: "sensorId inválido" });
      }

      where.sensorId = parsedSensorId;
    }

    if (alertType) {
      where.alertType = alertType;
    } else if (type) {
      where.alertType = { startsWith: `${type}_` };
    }

    const triggeredAt = toDateRange(from, to);
    if (triggeredAt) where.triggeredAt = triggeredAt;

    const alerts = await prisma.alertLog.findMany({
      where,
      include: alertInclude,
      orderBy: { triggeredAt: "desc" },
      take: toLimit(limit),
    });

    res.json(alerts.map(serialize));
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

    const alert = await prisma.alertLog.findUnique({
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
