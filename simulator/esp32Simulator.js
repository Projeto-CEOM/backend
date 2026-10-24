import "dotenv/config";

const API_URL = (process.env.API_URL ?? "http://localhost:6767/api").replace(
  /\/$/,
  "",
);
// Cada sensor é "espId:port" (ex.: SENSORS=1:0,1:1,2:0).
const SENSORS = (process.env.SENSORS ?? "1:0")
  .split(",")
  .map((key) => key.trim())
  .filter(Boolean);
// api key do tenant (tabela public.tenants). Sem ela a API responde 401.
const API_KEY = process.env.API_KEY ?? "";
const INTERVAL_MS = Number(process.env.INTERVAL_MS ?? 60000);
const EXCURSION_CHANCE = Number(process.env.EXCURSION_CHANCE ?? 0.15);
const RUN_ONCE = process.argv.includes("--once");

const SIGNALS = {
  tempValue: {
    start: 22,
    min: 18,
    max: 27,
    step: 0.4,
    excursion: 9,
    unit: "°C",
  },
  humValue: {
    start: 55,
    min: 40,
    max: 70,
    step: 1.5,
    excursion: 25,
    unit: "%",
  },
  co2Value: {
    start: 600,
    min: 400,
    max: 900,
    step: 25,
    excursion: 700,
    unit: "ppm",
  },
};

const state = new Map(
  SENSORS.map((key) => [
    key,
    Object.fromEntries(
      Object.entries(SIGNALS).map(([field, config]) => [field, config.start]),
    ),
  ]),
);

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function round(value) {
  return Math.round(value * 100) / 100;
}

function nextReading(key) {
  const current = state.get(key);
  const excursion = Math.random() < EXCURSION_CHANCE;
  const field = excursion
    ? Object.keys(SIGNALS)[Math.floor(Math.random() * 3)]
    : null;

  const reading = {};

  for (const [name, config] of Object.entries(SIGNALS)) {
    const drift = (Math.random() - 0.5) * 2 * config.step;
    const value = clamp(current[name] + drift, config.min, config.max);

    current[name] = value;

    reading[name] = round(
      name === field
        ? value + config.excursion * (Math.random() < 0.5 ? -1 : 1)
        : value,
    );
  }

  return { reading, excursionField: field };
}

function formatReading(reading) {
  return Object.entries(SIGNALS)
    .map(
      ([field, config]) =>
        `${field.replace("Value", "")} ${reading[field]}${config.unit}`,
    )
    .join("  ");
}

async function send(key) {
  const [espId, port] = key.split(":");
  const { reading, excursionField } = nextReading(key);
  const stamp = new Date().toLocaleTimeString("pt-BR");
  const prefix = `[${stamp}] ESP ${espId} porta ${port}  ${formatReading(reading)}`;

  try {
    const response = await fetch(`${API_URL}/readings`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(API_KEY && { "x-api-key": API_KEY }),
      },
      body: JSON.stringify({ espId, port: Number(port), ...reading }),
      signal: AbortSignal.timeout(10000),
    });

    const body = await response.json().catch(() => null);

    if (!response.ok) {
      console.error(`${prefix} -> ${response.status} ${body?.error ?? ""}`);

      if (response.status === 401) {
        console.error(
          "  Informe a api key do tenant em API_KEY (veja GET /api/tenants ou o seed de bootstrap).",
        );
      }

      if (response.status === 404) {
        console.error(
          `  Cadastre o ESP (POST ${API_URL}/esp) e o sensor { espId: ${espId}, port: ${port} } (POST ${API_URL}/sensor) antes de simular.`,
        );
      }

      return;
    }

    const alerts = body?.alerts ?? [];
    const marker = excursionField ? " (excursão forçada)" : "";

    console.log(`${prefix} -> 201${marker}`);
    alerts.forEach((alert) =>
      console.log(`  ${alert.alertType}: ${alert.message}`),
    );
  } catch (err) {
    console.error(`${prefix} -> falha de rede: ${err.message}`);
  }
}

async function tick() {
  for (const key of SENSORS) {
    await send(key);
  }
}

async function main() {
  if (!API_KEY) {
    console.error(
      "API_KEY não definida: a ingestão agora exige a api key do tenant no header x-api-key.",
    );
    process.exit(1);
  }

  console.log(
    `Simulador ESP32 -> ${API_URL}/readings | sensores: ${SENSORS.join(", ")} | intervalo: ${INTERVAL_MS}ms`,
  );

  await tick();

  if (RUN_ONCE) return;

  const timer = setInterval(tick, INTERVAL_MS);

  process.on("SIGINT", () => {
    clearInterval(timer);
    console.log("\nSimulador encerrado.");
    process.exit(0);
  });
}

main();
