const { PrismaClient } = require("@prisma/client");
const { PrismaPg } = require("@prisma/adapter-pg");

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });

const MAX_CONNECT_ATTEMPTS = 3;
const RETRY_DELAY_MS = 3000;

async function connectDB(attempt = 1) {
    try {
        await prisma.$connect();
        console.log("Conectado ao banco de dados");
    } catch (err) {
        console.error(
            `Erro ao conectar no banco (tentativa ${attempt}/${MAX_CONNECT_ATTEMPTS}):`,
            err.message,
        );

        if (attempt >= MAX_CONNECT_ATTEMPTS) {
            process.exit(1);
        }

        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
        return connectDB(attempt + 1);
    }
}

module.exports = { prisma, connectDB };