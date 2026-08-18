# CEOM — Backend de monitoramento ambiental

Guia para agentes e devs que forem mexer neste repositório. Fonte funcional:
`Funcionalidades do sistema.pdf` (na raiz).

## 1. O que é o sistema

Plataforma de monitoramento ambiental de salas. Sensores ESP32 instalados em
cada sala enviam leituras de **temperatura, umidade e CO2**; o backend valida
cada leitura contra os **limites configurados**, registra **alertas** quando o
valor sai da faixa (e quando normaliza) e notifica os **canais/grupos do
Telegram** vinculados à sala. O front (React) consome esse backend para:

- **Aba admin** — cadastro/edição de salas, sensores, limites (por sala ou por
  sensor) e canais do Telegram.
- **Dashboard** — dados em tempo real, filtros de busca e alerta visual quando
  houve valor fora do limite em um período.
- **Painel gráfico** — série do dia, resumo diário (média/mediana) e tabela por hora.
- **Histórico de alertas** — listagem e filtro dos disparos.

Hierarquia do domínio: `Room` (sala) → `Sensor` (dispositivo) → `SensorReading`
(leitura). `Limit` pende de sala **ou** de sensor; `AlertLog` guarda o histórico
de disparos; `TelegramContact` + `RoomTelegramContact` definem quem é notificado.

## 2. Stack

| Camada | Escolha |
| --- | --- |
| Runtime | Node.js (CommonJS, `require`) |
| HTTP | Express 5 + CORS |
| ORM | Prisma 7 com driver adapter `@prisma/adapter-pg` |
| Banco | PostgreSQL (Supabase em dev) |
| Auth | JWT (`jsonwebtoken`) + `bcrypt` |

> **Node 20.19+ / 22 é obrigatório para a CLI do Prisma 7.** Em Node 20.16 o
> `npx prisma ...` quebra com `ERR_REQUIRE_ESM` em `@prisma/dev`. O servidor em si
> roda em Node 20.16, mas `migrate`/`generate` precisam da versão maior.

## 3. Estrutura

```
Server.js                  bootstrap: dotenv -> connectDB() -> app.listen
src/App.js                 express, cors, json, monta /api
src/routes/Index.js        agregador das rotas
src/controllers/           uma função por endpoint (validação + orquestração)
src/services/              ConnectDB, LimitService, AlertService, TelegramService
src/middlewares/           AuthMiddleware (arquivo sem extensão), RequireRole.js
src/utils/                 helpers puros e reutilizáveis
simulator/esp32Simulator.js  gerador de leituras fake (fora de src)
prisma/schema.prisma       modelo + migrations versionadas
```

## 4. Convenções de código

Siga o que já existe — o padrão é consistente entre os controllers:

- **Controller** = `async function nome(req, res)` com `try/catch`; erros caem em
  `return handleError(res, err)`.
- **Erros conhecidos do Prisma antes do catch genérico**: `P2002` → 409,
  `P2025` → 404. `handleError` cuida de banco inacessível (P1001 e cia) devolvendo
  `500 { error: "Can't reach database" }` em vez de vazar host e stack.
- **Validação de entrada**: `requireFields(res, req.body, ["a", "b"])` responde
  400 com `Campos obrigatórios faltando: a, b` e retorna `false`. Use
  `if (!requireFields(...)) return;`. `0` e `false` são válidos; `""` não.
- **Serialização**: sempre converta `BigInt` → `String` e `Decimal` → `Number`
  (`decimalToNumber`, que preserva `null`) numa função `serialize()` local ao
  controller. Nunca devolva objeto do Prisma cru — `BigInt` quebra o `JSON.stringify`.
- **Query params de listagem**: `toBigInt`, `toDateRange(from, to)`, `toLimit`
  (`src/utils/parseQuery.js`). Listagens têm `take` com teto de 1000.
- **Mensagens de erro em português**, chave sempre `error`.
- **Sem TypeScript, sem testes automatizados** no repo hoje.

## 5. Endpoints

Base: `/api`. Auth ainda **não** está aplicada globalmente (a linha
`router.use(authMiddleware)` está comentada em `src/routes/Index.js`).

| Método | Rota | Descrição |
| --- | --- | --- |
| GET | `/health` | health check do Render; não toca no banco |
| POST | `/auth/register` | cria usuário (`role` opcional: `admin` \| `viewer`, default `viewer`) |
| POST | `/auth/login` | devolve JWT (`{ id, email, role }`) + dados do usuário |
| POST/GET/PUT/DELETE | `/rooms`, `/rooms/:id` | salas + limites de temperatura/umidade |
| POST/GET/PUT/DELETE | `/sensor`, `/sensor/:id` | sensores; `GET /sensor/room/:roomId` |
| POST | `/readings` | **ingestão do ESP32**; identifica por `identifier` ou `sensorId` |
| GET | `/readings` | filtros: `sensorId`, `roomId`, `from`, `to`, `limit` |
| GET | `/alerts` | filtros: `roomId`, `sensorId`, `type`, `alertType`, `from`, `to`, `limit` |
| GET | `/alerts/:id` | alerta específico |
| POST/GET/PUT/DELETE | `/telegram`, `/telegram/:id` | cadastro de canal/grupo |
| GET | `/telegram/room/:roomId` | canais que recebem alertas da sala |
| POST | `/telegram/:id/rooms` | vincula canal ↔ sala (`{ roomId }`) |
| DELETE | `/telegram/:id/rooms/:roomId` | desvincula |

`POST /readings` aceita valores parciais (só temperatura, por exemplo) e responde
`201` com a leitura serializada + `alerts[]` disparados por ela.

## 6. Regra de alerta (`src/services/AlertService.js`)

1. Para cada grandeza da leitura (`temperature`, `humidity`, `co2`) busca o limite
   vigente via `LimitService.getValidLimit`: **limite do sensor tem prioridade;
   sem ele, cai no limite da sala**. Sem limite cadastrado, não avalia.
2. Estado resolvido: `low` (< min), `high` (> max) ou `ok`.
3. `alert_logs.alert_type` guarda `"<tipo>_<estado>"` — ex.: `temperature_high`,
   `humidity_low`, `co2_ok`. Filtrar por família = `startsWith: "temperature_"`.
4. **Só grava quando o estado muda** em relação ao último log daquele sensor+tipo.
   Leitura fora do limite repetida não gera alerta novo; a volta à faixa gera o
   log de normalização (`_ok`), atendendo aos dois gatilhos do PDF.
5. Cada alerta criado dispara `TelegramService.notifyRoom(roomId, message)`.
6. **Sensor sem sala não gera alerta** — `alert_logs.room_id` é `NOT NULL`.

Falha na avaliação de alertas **não** derruba o `POST /readings`: a leitura já foi
gravada e o dispositivo não deve reenviar/duplicar. O erro só é logado.

## 7. Telegram

`TelegramService` usa a Bot API (`sendMessage`) com `fetch` nativo, timeout de 5s.
Sem `TELEGRAM_BOT_TOKEN` no `.env` o envio é pulado silenciosamente (o alerta
continua sendo gravado). Envio é best-effort: falha em um canal não interrompe os
demais nem o fluxo de leitura.

## 8. Simulador ESP32

```bash
npm run simulate                       # 1 leitura/min para ESP32-SIM-01
node simulator/esp32Simulator.js --once
SENSORS=esp32-sala-14,esp32-sala-15 INTERVAL_MS=5000 EXCURSION_CHANCE=0.5 npm run simulate
```

Random walk suave dentro da faixa normal, com chance configurável de estourar o
limite (a excursão não persiste no estado, então a leitura seguinte normaliza e
exercita o alerta de volta ao normal). O sensor precisa existir com aquele
`identifier` — senão a API responde 404 e o simulador avisa.

Variáveis: `API_URL` (default `http://localhost:6767/api`), `SENSORS`,
`INTERVAL_MS` (default 60000), `EXCURSION_CHANCE` (default 0.15).

## 9. Comandos

```bash
npm run dev        # nodemon Server.js
npm start          # node Server.js (usado pelo Render)
npm run simulate   # simulador ESP32
npx prisma generate            # precisa de Node >= 20.19
npx prisma migrate dev --name x
npx prisma migrate deploy
```

`.env`: `DATABASE_URL`, `JWT_SECRET`, `PORT` (default 6767), `TELEGRAM_BOT_TOKEN` (opcional).

## 10. Modelo de dados

O PDF chama a tabela de usuários de `administrators`; no schema ela é `users`
(model `User`) e ganhou **`role` (VARCHAR(20), default `viewer`)** — valores
válidos em `src/utils/roles.js`. `RequireRole` (`requireRole("admin")`) já existe
para proteger rotas, mas ainda não está aplicado em nenhuma.

Demais tabelas seguem o PDF: `configurations`, `retention_schedule`, `rooms`,
`sensors`, `sensor_readings`, `sensor_readings_summary`, `telegram_contacts`,
`room_telegram_contacts`, `limits`, `alert_logs`.

## 11. Deploy no Render

`render.yaml` (blueprint) já define o serviço web:

| Item | Valor |
| --- | --- |
| Build | `npm ci && npx prisma migrate deploy` |
| Start | `npm start` |
| Health check | `/api/health` |
| Node | `NODE_VERSION=22.22.3` (a CLI do Prisma 7 não roda em 20.16) |

`prisma generate` roda sozinho no `postinstall`. As migrations são aplicadas no
**build**, então um deploy com migration nova já sobe o banco junto.

Variáveis a configurar no painel (`sync: false` = você preenche): `DATABASE_URL`
e `TELEGRAM_BOT_TOKEN`. `JWT_SECRET` é gerado pelo Render no primeiro deploy —
se o front já tem tokens válidos, troque para o segredo atual antes de subir.

Cuidados:

- **Use só um lockfile.** O repo tem `package-lock.json` versionado; se o
  `yarn.lock` for commitado, o Render passa a usar yarn e o `npm ci` do build quebra.
- `DATABASE_URL` do Supabase deve ser a **pooler** (porta 5432/6543 do
  `*.pooler.supabase.com`), não a conexão direta.
- No plano free o serviço hiberna; a primeira requisição depois da hibernação
  demora alguns segundos.
- `connectDB` tenta 3 vezes (3s de intervalo) antes de `process.exit(1)`, para
  tolerar banco frio no boot; se estourar, o Render reinicia o serviço.

## 12. Documentação da API (Apidog)

`CEOM Backend.Apidog.json` — projeto Apidog com as 26 rotas, exemplos de request
e response reais, e os erros documentados (400/401/404/409/500). Importe em
*Apidog → Import → Apidog*. Dois environments: **Local**
(`http://localhost:6767/api`) e **Render** (ajuste a URL do seu serviço). O login
salva o JWT na variável global `access_token`.

Ao criar ou alterar rota, atualize esse arquivo junto — ele é a doc que o front consome.

## 13. O que ainda falta em relação ao PDF

- Agregações: `sensor_readings_summary` não é populado; falta média/mediana e
  resumo por hora/dia para o painel gráfico.
- `configurations` e `retention_schedule` não têm controller nem job de expurgo.
- Vínculo do Telegram **por sensor** (o schema só relaciona canal ↔ sala).
- Auth/roles não aplicados nas rotas (tudo aberto hoje).
- Sem testes automatizados e sem `.env.example`.
