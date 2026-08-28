require("dotenv/config");
const app = require("./src/App");
const { connectDB } = require("./src/services/ConnectDB");
const { initTelegramBotListener } = require("./src/services/TelegramBotListener");

const PORT = process.env.PORT || 6767;

connectDB().then(async () => {
  await initTelegramBotListener();
  app.listen(PORT, () => console.log(`Servidor rodando na porta ${PORT}`));
});
