const { prisma } = require("../services/connectDB");

async function create(req, res) {
  try {
    console.log("Body: ", req.body);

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
          create: (limits ?? []).map((l) => ({
            type: l.type,
            minValue: l.minValue,
            maxValue: l.maxValue,
          })),
        },
      },
      include: { limits: true },
    });

    res.status(201).json({
      ...room,
      id: room.id.toString(),
      limits: room.limits.map((l) => ({
        ...l,
        id: l.id.toString(),
        roomId: l.roomId.toString(),
        sensorId: l.sensorId ? l.sensorId.toString() : null,
      })),
    });
  } catch (err) {
    console.log("err: ", err);

    res.status(500).json({ error: err.message });
  }
}

module.exports = { create };
