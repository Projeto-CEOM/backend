require("dotenv").config();
const { TelegramClient } = require("telegram");
const { StringSession } = require("telegram/sessions");
const { Api } = require("telegram/tl");

const TELEGRAM_API = "https://api.telegram.org";
const REQUEST_TIMEOUT_MS = 5000;

let cachedClient = null;

function isEnabled() {
  return Boolean(process.env.TELEGRAM_BOT_TOKEN);
}

async function getTelegramUserClient() {
  // Se já existe um cliente instanciado, reutiliza ele para não lotar de conexões
  if (cachedClient && cachedClient.connected) {
    return cachedClient;
  }

  const apiId = Number(process.env.TELEGRAM_API_ID);
  const apiHash = process.env.TELEGRAM_API_HASH;

  if (!apiId || !apiHash) {
    throw new Error("TELEGRAM_API_ID e TELEGRAM_API_HASH precisam estar no .env");
  }

  const stringSession = new StringSession(process.env.TELEGRAM_SESSION || "");
  cachedClient = new TelegramClient(stringSession, apiId, apiHash, {
    connectionRetries: 3,
  });

  console.log("[Telegram] Conectando ao cliente MTProto (Userbot)...");
  await cachedClient.connect();
  console.log("[Telegram] Cliente Userbot conectado com sucesso!");
  
  return cachedClient;
}

async function createGroupAndSetup(groupName, requesterUsername) {
  const client = await getTelegramUserClient();
  const botUsername = process.env.TELEGRAM_BOT_USERNAME;

  if (!botUsername) {
    throw new Error("TELEGRAM_BOT_USERNAME precisa estar configurado no .env");
  }

  // 1. IMPORTAÇÃO TEMPORÁRIA DO CONTATO
  // Isso força o Telegram a conhecer o número na conta do seu amigo
  try {
    console.log(`[Telegram] Importando contato temporário: ${requesterUsername}`);
    await client.invoke(
      new Api.contacts.ImportContacts({
        contacts: [
          new Api.InputPhoneContact({
            clientId: BigInt(Math.floor(Math.random() * 10000000)),
            phone: requesterUsername, // O número de telefone passado dinamicamente
            firstName: "Temp",
            lastName: "User-Ceom"
          })
        ]
      })
    );
  } catch (importErr) {
    console.error("[Telegram] Erro ao importar contato temporário:", importErr.message);
    throw new Error("PHONE_NOT_FOUND_ON_TELEGRAM");
  }

  // 2. Cria o grupo
  const result = await client.invoke(
    new Api.channels.CreateChannel({
      title: groupName,
      about: `Grupo de alertas criado automaticamente para: ${groupName}`,
      megagroup: true,
    })
  );

  const createdChat = result.chats[0];
  const telegramChatId = `-100${createdChat.id.toString()}`;

  // 3. Adiciona o Bot
  await client.invoke(
    new Api.channels.InviteToChannel({
      channel: createdChat,
      users: [botUsername],
    })
  );

  // 4. Promove o Bot a Admin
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

  // 5. Adiciona quem fez o request (Agora o getEntity não vai falhar)
  const requesterUser = await client.getEntity(requesterUsername);
  await client.invoke(
    new Api.channels.InviteToChannel({
      channel: createdChat,
      users: [requesterUser],
    })
  );
  const requesterTelegramId = requesterUser.id.toString();

  await client.invoke(
    new Api.channels.EditAdmin({
      channel: createdChat,
      userId: requesterUser, 
      adminRights: new Api.ChatAdminRights({
        changeInfo: true,
        postMessages: true,
        editMessages: true,
        deleteMessages: true,
        banUsers: true,
        inviteUsers: true,
        pinMessages: true,
        addAdmins: true, // <--- OBRIGATÓRIO para o Telegram aceitar a transferência automática
        manageCall: true,
      }),
      rank: "Dono", 
    })
  );
  await new Promise((resolve) => setTimeout(resolve, 10000));

  // 6. LIMPEZA: Deleta o contato da agenda do seu amigo antes de sair do canal
  try {
    console.log(`[Telegram] Removendo contato temporário ID: ${requesterUser.id}`);
    await client.invoke(
      new Api.contacts.DeleteContacts({
        id: [requesterUser.id]
      })
    );
    console.log(`[Telegram] Contato ${requesterUsername} limpo da agenda com sucesso.`);
  } catch (deleteErr) {
    // Registra o erro se falhar a remoção, mas não quebra a resposta principal
    console.error("[Telegram] Aviso: Falha ao deletar contato temporário da agenda:", deleteErr.message);
  }

  // 7. Sai do grupo — a conta userbot só serve pra criar
  await client.invoke(
    new Api.channels.LeaveChannel({ channel: createdChat })
  );  

  return { telegramChatId, requesterTelegramId };
}

async function getIdByUsername(username) {
  const client = await getTelegramUserClient();
  const user = await client.getEntity(username);
  return {
    id: user.id.toString(),
    username: user.username || null,
    firstName: user.firstName || null,
    lastName: user.lastName || null,
  };
}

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
  getIdByUsername,
  promoteToAdmin,
  kickMember,
};
