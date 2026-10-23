require("dotenv/config");
const app = require("./src/App");
const { connectDB, prisma } = require("./src/services/ConnectDB");
const { connectMongo, ensureCollections } = require("./src/services/MongoDB");
const { startPolling, replyToChat } = require("./src/services/TelegramBotListener"); // ⬅ linha nova
const { findUserIdByCode, clearVerification } = require("./src/utils/telegramVerification"); // ⬅ linha nova

const PORT = process.env.PORT || 6767;

async function bootstrap() {
  await connectDB();
  await connectMongo();
  await ensureCollections();
}

bootstrap().then(() => {
  app.listen(PORT, () => console.log(`Servidor rodando na porta ${PORT}`));
  startPolling(async (code, chatId) => {
    const userId = findUserIdByCode(code);
    if (!userId) return replyToChat(chatId, "Código inválido ou expirado.");

    await prisma.user.update({ where: { id: userId }, data: { telegramVerified: true } });
    clearVerification(userId);
    await replyToChat(chatId, "✅ Telegram verificado com sucesso!");
  });
});
