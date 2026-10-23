const { handleError } = require("../utils/handleError");
const { toBigInt, toMongoDateRange } = require("../utils/parseQuery");
const { decimalToNumber } = require("../utils/decimalToNumber");
const {
  parsePagination,
  paginated,
  mongoSort,
} = require("../utils/pagination");

const SORTABLE = {
  id: "_id",
  triggeredAt: "triggeredAt",
  alertType: "alertType",
  value: "value",
  roomName: "roomName",
};

function serialize(alert) {
  return {
    id: alert._id.toString(),
    roomId: alert.roomId,
    roomName: alert.roomName ?? null,
    sensorId: alert.sensorId,
    sensorIdentifier: alert.sensorIdentifier ?? null,
    alertType: alert.alertType,
    value: decimalToNumber(alert.value),
    message: alert.message,
    triggeredAt: alert.triggeredAt,
  };
}

async function findAll(req, res) {
  try {
    const { roomId, sensorId, type, alertType, from, to } = req.query;
    const paging = parsePagination(res, req.query, {
      sortable: SORTABLE,
      defaultSortBy: "triggeredAt",
      maxPageSize: 20000,
    });
    if (!paging) return;

    const filter = {};

    if (roomId) {
      const parsedRoomId = toBigInt(roomId);

      if (parsedRoomId === null) {
        return res.status(400).json({ error: "roomId inválido" });
      }

      filter.roomId = parsedRoomId;
    }

    if (sensorId) {
      const parsedSensorId = toBigInt(sensorId);

      if (parsedSensorId === null) {
        return res.status(400).json({ error: "sensorId inválido" });
      }

      filter.sensorId = parsedSensorId;
    }

    if (alertType) filter.alertType = alertType;
    else if (type) filter.family = type;

    const triggeredAt = toMongoDateRange(from, to);
    if (triggeredAt) filter.triggeredAt = triggeredAt;

    const { items, total } = await req.mongo.alerts.findPage({
      ...filter,
      sort: mongoSort(SORTABLE, paging),
      skip: paging.skip,
      limit: paging.take,
    });

    res.json(paginated(items.map(serialize), total, paging));
  } catch (err) {
    return handleError(res, err);
  }
}

async function findById(req, res) {
  try {
    const alert = await req.mongo.alerts.findById(req.params.id);

    if (!alert) {
      return res.status(404).json({ error: "Alerta não encontrado" });
    }

    res.json(serialize(alert));
  } catch (err) {
    return handleError(res, err);
  }
}

module.exports = { findAll, findById };
