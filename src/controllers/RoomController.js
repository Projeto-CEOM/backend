const { prisma } = require("../services/connectDB");

function serialize(room) {
    return { ...room, id: room.id.toString() };
}

async function create(req, res) {
    try {
        const { name, description } = req.body;

        const room = await prisma.room.create({ data: { name, description } });

        res.status(201).json(serialize(room));
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
}

async function findAll(req, res) {
    try {
        const rooms = await prisma.room.findMany();
        res.json(rooms.map(serialize));
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
}

async function findById(req, res) {
    try {
        const { id } = req.params;

        const room = await prisma.room.findUnique({ where: { id: BigInt(id) } });

        if (!room) {
            return res.status(404).json({ error: "Sala não encontrada" });
        }

        res.json(serialize(room));
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
}

async function update(req, res) {
    try {
        const { id } = req.params;
        const { name, description } = req.body;

        const room = await prisma.room.update({
            where: { id: BigInt(id) },
            data: { name, description },
        });

        res.json(serialize(room));
    } catch (err) {
        if (err.code === "P2025") {
            return res.status(404).json({ error: "Sala não encontrada" });
        }
        res.status(500).json({ error: err.message });
    }
}

async function remove(req, res) {
    try {
        const { id } = req.params;

        await prisma.room.delete({ where: { id: BigInt(id) } });

        res.status(204).send();
    } catch (err) {
        if (err.code === "P2025") {
            return res.status(404).json({ error: "Sala não encontrada" });
        }
        res.status(500).json({ error: err.message });
    }
}

module.exports = { create, findAll, findById, update, remove };