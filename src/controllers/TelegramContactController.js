const { handleError } = require("../utils/handleError");
const { requireFields } = require("../utils/requiredFields");
const { toBigInt } = require("../utils/parseQuery");
const { parsePagination, paginated } = require("../utils/pagination");
const {
  createGroupAndSetup,
  promoteToAdmin,
  kickMember,
  sendMessage,
} = require("../services/TelegramService");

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

/**
 * POST /telegram-contacts
 * body: { name: string, roomIds?: (string|number)[] }
 */
async function create(req, res) {
  try {
    const requester = req.user;

    if (!requireFields(res, req.body, ["name"])) return;

    const { name, roomIds } = req.body;

    const requesterPhone = requester?.phone;

    if (!requesterPhone) {
      return res.status(400).json({
        error: "Seu usuário não possui um número de telefone cadastrado. Por favor, vincule seu Telegram no perfil primeiro.",
      });
    }

    let parsedRoomIds = [];
    if (roomIds !== undefined && roomIds !== null) {
      if (!Array.isArray(roomIds)) {
        return res.status(400).json({ error: "roomIds deve ser um array" });
      }

      if (roomIds.length > 0) {
        parsedRoomIds = roomIds.map(toBigInt);
        if (parsedRoomIds.some((id) => id === null)) {
          return res.status(400).json({ error: "Um ou mais roomIds fornecidos são inválidos" });
        }

        const rooms = await req.db.room.findMany({
          where: { id: { in: parsedRoomIds } },
        });

        if (rooms.length !== parsedRoomIds.length) {
          return res.status(404).json({ error: "Uma ou mais salas informadas não foram encontradas" });
        }
      }
    }

    let telegramChatId, requesterTelegramId;
    try {
      const result = await createGroupAndSetup(name, requesterPhone);
      telegramChatId = result.telegramChatId;
      requesterTelegramId = result.requesterTelegramId;
    } catch (err) {
      console.error("Erro na automação do Telegram (createGroupAndSetup):", err);
      return res.status(502).json({
        error: "Falha ao criar o grupo no Telegram.",
        details: err.message,
      });
    }

    const contact = await req.db.$transaction(async (tx) => {
      const newContact = await tx.telegramContact.create({
        data: { telegramId: telegramChatId, name },
      });

      if (parsedRoomIds.length > 0) {
        const roomLinks = parsedRoomIds.map((roomId) => ({
          roomId,
          telegramContactId: newContact.id,
        }));

        await tx.roomTelegramContact.createMany({ data: roomLinks });
      }

      return newContact;
    });

    try {
      await promoteToAdmin(telegramChatId, requesterTelegramId);
    } catch (err) {
      console.error("Aviso: Falha ao promover o usuário a Admin via Bot API:", err.message);
    }

    const result = await req.db.telegramContact.findUnique({
      where: { id: contact.id },
      include: contactInclude,
    });

    return res.status(201).json(serialize(result));
  } catch (err) {
    if (err.code === "P2002") {
      return res
        .status(409)
        .json({ error: "Já existe um registro cadastrado para este canal do Telegram" });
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
      return res.status(400).json({ error: "id do canal inválido" });
    }

    if (!requireFields(res, req.body, ["roomIds"])) return;

    const { roomIds } = req.body;

    if (!Array.isArray(roomIds) || roomIds.length === 0) {
      return res.status(400).json({ error: "roomIds deve ser um array não vazio" });
    }

    const parsedRoomIds = roomIds.map(toBigInt);
    if (parsedRoomIds.some((id) => id === null)) {
      return res.status(400).json({ error: "Um ou mais roomIds são inválidos" });
    }

    const contact = await req.db.telegramContact.findUnique({
      where: { id: contactId },
    });

    if (!contact) {
      return res.status(404).json({ error: "Canal não encontrado" });
    }

    const rooms = await req.db.room.findMany({
      where: { id: { in: parsedRoomIds } },
    });

    if (rooms.length !== parsedRoomIds.length) {
      return res.status(404).json({ error: "Uma ou mais salas informadas não foram encontradas" });
    }

    const roomLinks = parsedRoomIds.map((roomId) => ({
      roomId,
      telegramContactId: contactId,
    }));

    await req.db.roomTelegramContact.createMany({
      data: roomLinks,
      skipDuplicates: true,
    });

    const updated = await req.db.telegramContact.findUnique({
      where: { id: contactId },
      include: contactInclude,
    });

    return res.status(200).json(serialize(updated));
  } catch (err) {
    return handleError(res, err);
  }
}

/**
 * DELETE /telegram-contacts/:id/rooms
 * body: { roomIds: (string|number)[] }
 */
async function unlinkRoom(req, res) {
  try {
    const contactId = toBigInt(req.params.id);

    if (contactId === null) {
      return res.status(400).json({ error: "id do canal inválido" });
    }

    if (!requireFields(res, req.body, ["roomIds"])) return;

    const { roomIds } = req.body;

    if (!Array.isArray(roomIds) || roomIds.length === 0) {
      return res.status(400).json({ error: "roomIds deve ser um array não vazio" });
    }

    const parsedRoomIds = roomIds.map(toBigInt);
    if (parsedRoomIds.some((id) => id === null)) {
      return res.status(400).json({ error: "Um ou mais roomIds são inválidos" });
    }

    const { count } = await req.db.roomTelegramContact.deleteMany({
      where: {
        telegramContactId: contactId,
        roomId: { in: parsedRoomIds },
      },
    });

    if (count === 0) {
      return res.status(404).json({ error: "Nenhum vínculo encontrado para as salas fornecidas" });
    }

    const updated = await req.db.telegramContact.findUnique({
      where: { id: contactId },
      include: contactInclude,
    });

    return res.status(200).json(serialize(updated));
  } catch (err) {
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