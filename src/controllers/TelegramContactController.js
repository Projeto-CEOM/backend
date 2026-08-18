const { prisma } = require("../services/ConnectDB");
const { handleError } = require("../utils/handleError");
const { requireFields } = require("../utils/requiredFields");
const { toBigInt } = require("../utils/parseQuery");

const contactInclude = {
  rooms: { include: { room: true } },
};

function serialize(contact) {
  return {
    id: contact.id.toString(),
    telegramId: contact.telegramId,
    name: contact.name,
    rooms: (contact.rooms ?? []).map((link) => ({
      id: link.room.id.toString(),
      name: link.room.name,
    })),
  };
}

async function create(req, res) {
  try {
    const { telegramId, name } = req.body;

    if (!requireFields(res, req.body, ["telegramId"])) return;

    const contact = await prisma.telegramContact.create({
      data: { telegramId: String(telegramId), name },
      include: contactInclude,
    });

    res.status(201).json(serialize(contact));
  } catch (err) {
    if (err.code === "P2002") {
      return res
        .status(409)
        .json({ error: "Já existe um canal com esse telegramId" });
    }
    return handleError(res, err);
  }
}

async function findAll(req, res) {
  try {
    const contacts = await prisma.telegramContact.findMany({
      include: contactInclude,
      orderBy: { id: "asc" },
    });

    res.json(contacts.map(serialize));
  } catch (err) {
    return handleError(res, err);
  }
}

async function findById(req, res) {
  try {
    const contactId = toBigInt(req.params.id);

    if (contactId === null) {
      return res.status(400).json({ error: "id inválido" });
    }

    const contact = await prisma.telegramContact.findUnique({
      where: { id: contactId },
      include: contactInclude,
    });

    if (!contact) {
      return res.status(404).json({ error: "Canal não encontrado" });
    }

    res.json(serialize(contact));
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

    const links = await prisma.roomTelegramContact.findMany({
      where: { roomId },
      include: { telegramContact: { include: contactInclude } },
    });

    res.json(links.map((link) => serialize(link.telegramContact)));
  } catch (err) {
    return handleError(res, err);
  }
}

async function update(req, res) {
  try {
    const contactId = toBigInt(req.params.id);

    if (contactId === null) {
      return res.status(400).json({ error: "id inválido" });
    }

    const { telegramId, name } = req.body;

    const contact = await prisma.telegramContact.update({
      where: { id: contactId },
      data: {
        ...(telegramId !== undefined && { telegramId: String(telegramId) }),
        ...(name !== undefined && { name }),
      },
      include: contactInclude,
    });

    res.json(serialize(contact));
  } catch (err) {
    if (err.code === "P2002") {
      return res
        .status(409)
        .json({ error: "Já existe um canal com esse telegramId" });
    }
    if (err.code === "P2025") {
      return res.status(404).json({ error: "Canal não encontrado" });
    }
    return handleError(res, err);
  }
}

async function remove(req, res) {
  try {
    const contactId = toBigInt(req.params.id);

    if (contactId === null) {
      return res.status(400).json({ error: "id inválido" });
    }

    await prisma.$transaction(async (tx) => {
      await tx.roomTelegramContact.deleteMany({
        where: { telegramContactId: contactId },
      });
      await tx.telegramContact.delete({ where: { id: contactId } });
    });

    res.status(200).json({ message: "Canal removido com sucesso" });
  } catch (err) {
    if (err.code === "P2025") {
      return res.status(404).json({ error: "Canal não encontrado" });
    }
    return handleError(res, err);
  }
}

async function linkRoom(req, res) {
  try {
    const contactId = toBigInt(req.params.id);

    if (contactId === null) {
      return res.status(400).json({ error: "id inválido" });
    }

    if (!requireFields(res, req.body, ["roomId"])) return;

    const roomId = toBigInt(req.body.roomId);

    if (roomId === null) {
      return res.status(400).json({ error: "roomId inválido" });
    }

    const [contact, room] = await Promise.all([
      prisma.telegramContact.findUnique({ where: { id: contactId } }),
      prisma.room.findUnique({ where: { id: roomId } }),
    ]);

    if (!contact) {
      return res.status(404).json({ error: "Canal não encontrado" });
    }

    if (!room) {
      return res.status(404).json({ error: "Sala não encontrada" });
    }

    await prisma.roomTelegramContact.create({
      data: { roomId, telegramContactId: contactId },
    });

    const updated = await prisma.telegramContact.findUnique({
      where: { id: contactId },
      include: contactInclude,
    });

    res.status(201).json(serialize(updated));
  } catch (err) {
    if (err.code === "P2002") {
      return res.status(409).json({ error: "Canal já vinculado a essa sala" });
    }
    return handleError(res, err);
  }
}

async function unlinkRoom(req, res) {
  try {
    const contactId = toBigInt(req.params.id);
    const roomId = toBigInt(req.params.roomId);

    if (contactId === null || roomId === null) {
      return res.status(400).json({ error: "id ou roomId inválido" });
    }

    await prisma.roomTelegramContact.delete({
      where: {
        roomId_telegramContactId: { roomId, telegramContactId: contactId },
      },
    });

    res.status(200).json({ message: "Vínculo removido com sucesso" });
  } catch (err) {
    if (err.code === "P2025") {
      return res.status(404).json({ error: "Vínculo não encontrado" });
    }
    return handleError(res, err);
  }
}

module.exports = {
  create,
  findAll,
  findById,
  findByRoom,
  update,
  remove,
  linkRoom,
  unlinkRoom,
};
