const { prisma } = require("../services/connectDB");

function serialize(room) {
  return {
    ...room,
    id: room.id.toString(),
    limits: room.limits.map((l) => ({
      ...l,
      id: l.id.toString(),
      roomId: l.roomId.toString(),
      sensorId: l.sensorId ? l.sensorId.toString() : null,
      minValue: l.minValue !== null ? Number(l.minValue) : null,
      maxValue: l.maxValue !== null ? Number(l.maxValue) : null,
    })),
  };
}

async function create(req, res) {
  try {
    const { name, description, limits } = req.body;

    const room = await prisma.room.create({
      data: {
        name,
        description,
        limits: {
          create: (limits ?? []).map((l) => ({
            type: l.type,
            minValue: l.minValue,
            maxValue: l.maxValue,
          })),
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

module.exports = { create, getRoomAndLimits };
