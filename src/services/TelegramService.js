require("dotenv").config();
const { TelegramClient } = require("telegram");
const { StringSession } = require("telegram/sessions");
const { Api } = require("telegram/tl");

const TELEGRAM_API = "https://api.telegram.org";
const REQUEST_TIMEOUT_MS = 5000;

function isEnabled() {
  return Boolean(process.env.TELEGRAM_BOT_TOKEN);
}

async function getTelegramUserClient() {
  const apiId = Number(process.env.TELEGRAM_API_ID);
  const apiHash = process.env.TELEGRAM_API_HASH;

  if (!apiId || !apiHash) {
    throw new Error("TELEGRAM_API_ID e TELEGRAM_API_HASH precisam estar no .env");
  }

  const stringSession = new StringSession(process.env.TELEGRAM_SESSION || "");
  const client = new TelegramClient(stringSession, apiId, apiHash, {
    connectionRetries: 5,
  });

  if (!process.env.TELEGRAM_SESSION) {
    const input = require("input");
    await client.start({
      phoneNumber: async () => await input.text("Número com DDD (ex: +5549999999999): "),
      password: async () => await input.text("Senha 2FA (se houver, senão aperte Enter): "),
      phoneCode: async () => await input.text("Código recebido no Telegram: "),
      onError: (err) => console.log(err),
    });

    console.log("\n=================== ATENÇÃO ===================");
    console.log("Copie a StringSession abaixo e adicione ao seu .env como TELEGRAM_SESSION:");
    console.log(client.session.save());
    console.log("===============================================\n");
  } else {
    await client.connect();
  }

  return client;
}

/**
 * Cria o grupo, adiciona o Bot e promove a Admin, adiciona quem fez o request pelo TELEFONE,
 * e por fim tira a conta userbot do grupo.
 */
async function createGroupAndSetup(groupName, requesterPhone) {
  const client = await getTelegramUserClient();
  const botUsername = process.env.TELEGRAM_BOT_USERNAME;

  if (!botUsername) {
    throw new Error("TELEGRAM_BOT_USERNAME precisa estar configurado no .env");
  }

  try {
    // 1. Cria o grupo
    const result = await client.invoke(
      new Api.channels.CreateChannel({
        title: groupName,
        about: `Grupo de alertas criado automaticamente para: ${groupName}`,
        megagroup: true,
      })
    );

    const createdChat = result.chats[0];
    const telegramChatId = `-100${createdChat.id.toString()}`;

    // 2. Adiciona o Bot
    await client.invoke(
      new Api.channels.InviteToChannel({
        channel: createdChat,
        users: [botUsername],
      })
    );

    // 3. Promove o Bot a Admin
    await client.invoke(
      new Api.channels.EditAdmin({
        channel: createdChat,
        userId: botUsername,
        adminRights: new Api.ChatAdminRights({
          postMessages: true,
          editMessages: true,
          deleteMessages: true,
          inviteUsers: true,
          pinMessages: true,
          banUsers: true,
          addAdmins: false,
        }),
        rank: "Bot de Avisos",
      })
    );

    // 4. Adiciona quem fez o request usando o TELEFONE
    // Importa o contato temporariamente na agenda do userbot para conseguir o objeto do usuário
    const imported = await client.invoke(
      new Api.contacts.ImportContacts({
        contacts: [
          new Api.InputPhoneContact({
            clientId: BigInt(Date.now()),
            phone: requesterPhone,
            firstName: "Usuário",
            lastName: "SisMAH",
          }),
        ],
      })
    );

    const requesterUser = imported.users[0];
    if (!requesterUser) {
      throw new Error(`Usuário com o telefone ${requesterPhone} não foi encontrado no Telegram.`);
    }

    await client.invoke(
      new Api.channels.InviteToChannel({
        channel: createdChat,
        users: [requesterUser],
      })
    );
    const requesterTelegramId = requesterUser.id.toString();

    // 5. Sai do grupo — a conta userbot só serve pra criar
    await client.invoke(
      new Api.channels.LeaveChannel({ channel: createdChat })
    );

    return { telegramChatId, requesterTelegramId };
  } finally {
    await client.disconnect();
  }
}

/**
 * Resolve um número de telefone para o ID interno do Telegram e dados do usuário.
 */
async function getIdByPhone(phone) {
  const client = await getTelegramUserClient();
  try {
    const imported = await client.invoke(
      new Api.contacts.ImportContacts({
        contacts: [
          new Api.InputPhoneContact({
            clientId: BigInt(Date.now()),
            phone: phone,
            firstName: "Consulta",
            lastName: "SisMAH",
          }),
        ],
      })
    );

    const user = imported.users[0];
    if (!user) return null;

    return {
      id: user.id.toString(),
      username: user.username || null,
      firstName: user.firstName || null,
      lastName: user.lastName || null,
      phone: user.phone || phone,
    };
  } finally {
    await client.disconnect();
  }
}

/**
 * Envia uma mensagem via Bot API padrão para qualquer chatId (usuário ou grupo -100...).
 */
async function sendMessage(chatId, text) {
  const response = await fetch(
    `${TELEGRAM_API}/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    },
  );

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Telegram respondeu ${response.status}: ${body}`);
  }
}

async function promoteToAdmin(chatId, userId) {
  const response = await fetch(
    `${TELEGRAM_API}/bot${process.env.TELEGRAM_BOT_TOKEN}/promoteChatMember`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        user_id: userId,
        can_manage_chat: true,
        can_invite_users: true,
        can_restrict_members: true,
        can_pin_messages: true,
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    },
  );

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Telegram respondeu ${response.status}: ${body}`);
  }
}

async function kickMember(chatId, userId) {
  const response = await fetch(
    `${TELEGRAM_API}/bot${process.env.TELEGRAM_BOT_TOKEN}/banChatMember`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, user_id: userId }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    },
  );

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Telegram respondeu ${response.status}: ${body}`);
  }
}

async function notifyRoom(db, roomId, text) {
  if (!isEnabled()) {
    return { sent: 0, failed: 0, skipped: true };
  }

  const links = await db.roomTelegramContact.findMany({
    where: { roomId },
    include: { telegramContact: true },
  });

  let sent = 0;
  let failed = 0;

  for (const link of links) {
    try {
      await sendMessage(link.telegramContact.telegramId, text);
      sent++;
    } catch (err) {
      failed++;
      console.error(
        `Falha ao notificar canal ${link.telegramContact.telegramId}:`,
        err.message,
      );
    }
  }

  return { sent, failed, skipped: false };
}

module.exports = {
  isEnabled,
  sendMessage,
  notifyRoom,
  createGroupAndSetup,
  getIdByPhone,
  promoteToAdmin,
  kickMember,
};