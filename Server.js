require("dotenv/config");
const app = require("./src/App");
const { connectDB } = require("./src/services/ConnectDB");

const PORT = process.env.PORT || 6767;

connectDB().then(() => {
  app.listen(PORT, () => console.log(`Servidor rodando na porta ${PORT}`));
});
