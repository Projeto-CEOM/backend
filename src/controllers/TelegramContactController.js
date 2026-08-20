const { handleError } = require("../utils/handleError");
const { requireFields } = require("../utils/requiredFields");
const { toBigInt } = require("../utils/parseQuery");
const { parsePagination, paginated } = require("../utils/pagination");

const SORTABLE = ["id", "telegramId", "name"];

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

    const contact = await req.db.telegramContact.create({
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
    const paging = parsePagination(res, req.query, {
      sortable: SORTABLE,
      defaultSortBy: "id",
      defaultSortOrder: "asc",
    });
    if (!paging) return;

    const { q } = req.query;

    const where = q
      ? {
          OR: [
            { name: { contains: q, mode: "insensitive" } },
            { telegramId: { contains: q } },
          ],
        }
      : {};

    const [contacts, total] = await Promise.all([
      req.db.telegramContact.findMany({
        where,
        include: contactInclude,
        orderBy: paging.orderBy,
        skip: paging.skip,
        take: paging.take,
      }),
      req.db.telegramContact.count({ where }),
    ]);

    res.json(paginated(contacts.map(serialize), total, paging));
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

    const contact = await req.db.telegramContact.findUnique({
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

    const paging = parsePagination(res, req.query, {
      sortable: { id: "telegramContactId" },
      defaultSortBy: "id",
      defaultSortOrder: "asc",
    });
    if (!paging) return;

    const where = { roomId };

    const [links, total] = await Promise.all([
      req.db.roomTelegramContact.findMany({
        where,
        include: { telegramContact: { include: contactInclude } },
        orderBy: paging.orderBy,
        skip: paging.skip,
        take: paging.take,
      }),
      req.db.roomTelegramContact.count({ where }),
    ]);

    res.json(
      paginated(
        links.map((link) => serialize(link.telegramContact)),
        total,
        paging,
      ),
    );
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

    const contact = await req.db.telegramContact.update({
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

    await req.db.$transaction(async (tx) => {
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
      req.db.telegramContact.findUnique({ where: { id: contactId } }),
      req.db.room.findUnique({ where: { id: roomId } }),
    ]);

    if (!contact) {
      return res.status(404).json({ error: "Canal não encontrado" });
    }

    if (!room) {
      return res.status(404).json({ error: "Sala não encontrada" });
    }

    await req.db.roomTelegramContact.create({
      data: { roomId, telegramContactId: contactId },
    });

    const updated = await req.db.telegramContact.findUnique({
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

    await req.db.roomTelegramContact.delete({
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
