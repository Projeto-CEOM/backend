const { PrismaClient } = require("@prisma/client");
const { PrismaPg } = require("@prisma/adapter-pg");

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });

async function connectDB() {
    try {
        await prisma.$connect();
        console.log("Conectado ao banco de dados");
    } catch (err) {
        console.error("Erro ao conectar no banco:", err.message);
        process.exit(1);
    }
}

module.exports = { prisma, connectDB };