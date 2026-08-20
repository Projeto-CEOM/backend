const TELEGRAM_API = "https://api.telegram.org";
const REQUEST_TIMEOUT_MS = 5000;

function isEnabled() {
  return Boolean(process.env.TELEGRAM_BOT_TOKEN);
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

// `db` é o client do schema do tenant dono da sala (req.db).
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

module.exports = { isEnabled, sendMessage, notifyRoom };
