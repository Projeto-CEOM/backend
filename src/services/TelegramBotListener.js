const TELEGRAM_API = "https://api.telegram.org";
let lastUpdateId = 0;
let pollingInterval = null;

async function getUpdates() {
  const response = await fetch(
    `${TELEGRAM_API}/bot${process.env.TELEGRAM_BOT_TOKEN}/getUpdates?offset=${lastUpdateId + 1}&timeout=30`,
  );
  const data = await response.json();
  return data.result || [];
}

async function replyToChat(chatId, text) {
  await fetch(`${TELEGRAM_API}/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text }),
  });
}

/**
 * Inicia o polling. onStartCommand recebe (code, chatId) sempre que
 * alguém manda "/start <code>" pro bot.
 */
function startPolling(onStartCommand) {
  if (pollingInterval) return; // já rodando

  const poll = async () => {
    try {
      const updates = await getUpdates();

      for (const update of updates) {
        lastUpdateId = update.update_id;

        const message = update.message;
        if (!message?.text) continue;

        const match = message.text.match(/^\/start\s+(\S+)$/);
        if (match) {
          const code = match[1];
          const chatId = message.chat.id.toString();
          await onStartCommand(code, chatId);
        }
      }
    } catch (err) {
      console.error("Erro no polling do Telegram:", err.message);
    } finally {
      pollingInterval = setTimeout(poll, 1000);
    }
  };

  poll();
}

function stopPolling() {
  clearTimeout(pollingInterval);
  pollingInterval = null;
}

module.exports = { startPolling, stopPolling, replyToChat };