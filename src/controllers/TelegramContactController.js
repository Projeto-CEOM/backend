const { handleError } = require("../utils/handleError");
const { requireFields } = require("../utils/requiredFields");
const { toBigInt } = require("../utils/parseQuery");
const { parsePagination, paginated } = require("../utils/pagination");
const {
  createGroupAndSetup,
  kickMember,
  sendMessage,
} = require("../services/TelegramService");
const { log } = require("node:console");

const SORTABLE = ["id", "telegramId", "name"];
const CARLOS_TELEGRAM_ID = process.env.CARLOS_TELEGRAM_ID;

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
      return res.status(409).json({ error: "Já existe um canal com esse telegramId" });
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
    if (contactId === null) return res.status(400).json({ error: "id inválido" });

    const contact = await req.db.telegramContact.findUnique({
      where: { id: contactId },
      include: contactInclude,
    });

    if (!contact) return res.status(404).json({ error: "Canal não encontrado" });

    res.json(serialize(contact));
  } catch (err) {
    return handleError(res, err);
  }
}

async function findByRoom(req, res) {
  try {
    const roomId = toBigInt(req.params.roomId);
    if (roomId === null) return res.status(400).json({ error: "roomId inválido" });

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

    res.json(paginated(links.map((link) => serialize(link.telegramContact)), total, paging));
  } catch (err) {
    return handleError(res, err);
  }
}

async function update(req, res) {
  try {
    const contactId = toBigInt(req.params.id);
    if (contactId === null) return res.status(400).json({ error: "id inválido" });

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
      return res.status(409).json({ error: "Já existe um canal com esse telegramId" });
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
    if (contactId === null) return res.status(400).json({ error: "id inválido" });

    await req.db.$transaction(async (tx) => {
      await tx.roomTelegramContact.deleteMany({ where: { telegramContactId: contactId } });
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
    if (contactId === null) return res.status(400).json({ error: "id inválido" });

    if (!requireFields(res, req.body, ["roomId"])) return;
    const roomId = toBigInt(req.body.roomId);
    if (roomId === null) return res.status(400).json({ error: "roomId inválido" });

    const [contact, room] = await Promise.all([
      req.db.telegramContact.findUnique({ where: { id: contactId } }),
      req.db.room.findUnique({ where: { id: roomId } }),
    ]);

    if (!contact) return res.status(404).json({ error: "Canal não encontrado" });
    if (!room) return res.status(404).json({ error: "Sala não encontrada" });

    await req.db.roomTelegramContact.create({ data: { roomId, telegramContactId: contactId } });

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
      where: { roomId_telegramContactId: { roomId, telegramContactId: contactId } },
    });

    res.status(200).json({ message: "Vínculo removido com sucesso" });
  } catch (err) {
    if (err.code === "P2025") {
      return res.status(404).json({ error: "Vínculo não encontrado" });
    }
    return handleError(res, err);
  }
}

/**
 * POST /telegram-contacts/create-group
 * body: { name, roomIds: (string|number)[] }
 */
async function createGroup(req, res) {
  try {
    const requester = req.user;

    if (!requireFields(res, req.body, ["name", "roomIds"])) return;
    const { name } = req.body;

    if (!requester.phone || !requester.telegramVerified) {
      return res.status(403).json({
        error: "Você precisa verificar seu telefone no Telegram antes de criar um grupo",
        reason: "TELEGRAM_NOT_VERIFIED",
      });
    }

    if (!Array.isArray(req.body.roomIds) || req.body.roomIds.length === 0) {
      return res.status(400).json({ error: "roomIds deve ser uma lista não vazia" });
    }

    const roomIds = req.body.roomIds.map(toBigInt);
    if (roomIds.some((id) => id === null)) {
      return res.status(400).json({ error: "Um ou mais roomIds são inválidos" });
    }

    const rooms = await req.db.room.findMany({ where: { id: { in: roomIds } } });
    if (rooms.length !== roomIds.length) {
      return res.status(404).json({ error: "Uma ou mais salas não encontradas" });
    }

    let chatId, requesterTelegramId;
    try {
      const setup = await createGroupAndSetup(name, requester.phone);
      chatId = setup.telegramChatId;
      requesterTelegramId = setup.requesterTelegramId;
    } catch (err) {
      if (err.message === "PHONE_NOT_FOUND_ON_TELEGRAM") {
        return res.status(400).json({ error: "Seu telefone não tem uma conta ativa no Telegram" });
      }
      
      return res.status(502).json({ error: "Falha ao criar grupo no Telegram" });
    }
    if (CARLOS_TELEGRAM_ID) {
      try {
        await kickMember(chatId, CARLOS_TELEGRAM_ID);
      } catch (err) {
        console.error("Falha ao remover Carlos do grupo:", err.message);
      }
    }

    const contact = await req.db.$transaction(async (tx) => {
      const created = await tx.telegramContact.create({ data: { telegramId: chatId, name } });

      await tx.roomTelegramContact.createMany({
        data: roomIds.map((roomId) => ({ roomId, telegramContactId: created.id })),
      });

      return tx.telegramContact.findUnique({
        where: { id: created.id },
        include: contactInclude,
      });
    });

    await sendMessage(chatId, `👋 Grupo criado para: ${rooms.map((r) => r.name).join(", ")}`);

    res.status(201).json(serialize(contact));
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
  createGroup,
};