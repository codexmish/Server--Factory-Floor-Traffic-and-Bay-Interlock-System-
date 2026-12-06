# Factory Floor Traffic & Bay Interlock System – Backend

Backend for a factory junction traffic light system.

- Sensors send vehicle events (vehicle arrived / cleared).
- The **signal engine** decides which direction gets green.
- A **traffic light controller** (fake PLC for now) confirms every change with **ACK**.
- Operators can ask for a **manual green** or **return to automatic**.
- Every state change is saved in **PostgreSQL** with an **audit log**, so nothing is lost on restart.

**Safety rules the engine never breaks**

1. Conflicting directions are never green together (only one direction moves at a time).
2. Every change follows `GREEN → YELLOW (5s) → ALL_RED (2s) → GREEN`.
3. If the controller refuses a command (NACK) or does not answer in time, the junction goes **DEGRADED** and all signals go **RED** at once.

---

## 1. Tech Stack

| Part | Used |
| --- | --- |
| Runtime | Node.js, TypeScript (ESM) |
| Web framework | Express 5 |
| Validation | Zod 4 |
| Database | PostgreSQL (Neon) |
| ORM | Prisma 7 (`prisma-client` generator + `@prisma/adapter-pg`) |
| Dev server | tsx watch |
| Format / lint | Biome |

---

## 2. How to Run

```bash
npm install
cp .env.example .env          # put your own DATABASE_URL
npx prisma migrate deploy     # creates the tables
npx prisma generate           # creates src/generated/prisma
npm run dev                   # http://localhost:8000
```

When the server starts it connects to the database, starts the signal engine for every junction, then starts listening.

### Environment variables

| Name | Example | Meaning |
| --- | --- | --- |
| `NODE_ENV` | `development` | In development, error responses include the stack trace |
| `PORT` | `8000` | Server port |
| `BASE_URL` | `/api` | Prefix of every route |
| `DATABASE_URL` | `postgresql://USER:PASSWORD@localhost:5432/factory_interlock` | PostgreSQL connection |
| `FRONTEND_URL` | `http://localhost:3000` | Allowed CORS origin |

### Scripts

| Script | Job |
| --- | --- |
| `npm run dev` | Start the server with auto reload |
| `npm run typecheck` | TypeScript check |
| `npm run format:check` / `format:fix` | Biome format |
| `npm run lint:check` / `lint:fix` | Biome lint |

### API collection

Import `Factory Floor Traffic and Bay Interlock System.postman_collection.json` (in this folder) into Postman.

---

## 3. Project Structure

```
backend/
├── prisma/
│   ├── schema/
│   │   ├── schema.prisma          # generator + datasource
│   │   ├── enums.prisma           # Direction, JunctionMode, SignalStage, VehicleType, ...
│   │   ├── junction.prisma        # junction state (signals, mode, pending command, version)
│   │   ├── vehicle.prisma         # vehicle queue of every junction
│   │   ├── telemetryEvent.prisma  # every sensor event (event_id is the primary key)
│   │   └── auditLog.prisma        # history of everything that happened
│   └── migrations/                # SQL migrations
├── prisma.config.ts               # Prisma 7 config (schema folder + DATABASE_URL)
├── src/
│   ├── server.ts                  # connects DB, starts signal engine, starts Express
│   ├── app.ts                     # Express app: helmet, cors, json, routes, error handlers
│   ├── generated/prisma/          # Prisma client (generated, not in git)
│   └── app/
│       ├── domain/
│       │   ├── signal.domain.ts     # signal rules only (no DB): safety check, score, next step, command rules
│       │   └── telemetry.domain.ts  # telemetry rules only (no DB): APPLIED / STALE_IGNORED / IGNORED
│       ├── runtime/
│       │   └── signalEngine.ts      # the engine: reads DB, runs domain rules, timers, commands, ACK handling
│       ├── controllerAdapter/
│       │   └── fakePlc.ts           # fake traffic light controller (answers ACK, NACK, late ACK or nothing)
│       ├── module/
│       │   ├── junction/            # create, list, details, history, operator commands
│       │   ├── telemetry/           # sensor events
│       │   └── controllerAck/       # set how the fake light answers
│       ├── middleWares/
│       │   ├── zodValidation.ts     # checks request body with zod (400 on error)
│       │   ├── globalErrorHandler.ts# one error format for every error
│       │   └── notFoundRoute.ts     # 404 for unknown routes
│       ├── utils/
│       │   ├── appError.ts          # Error with a status code
│       │   ├── catchAsync.ts        # passes async errors to the error handler
│       │   └── sendResponse.ts      # one success format for every response
│       ├── lib/prisma.ts            # Prisma client with the pg adapter
│       ├── envConfig/index.ts       # reads .env
│       ├── interfaces/index.ts      # query type (page, limit, ...)
│       └── persistence/             # empty for now
├── .env.example
└── package.json
```

### Files inside every module

| File | Job |
| --- | --- |
| `*.router.ts` | Route + validation middleware + controller |
| `*.validation.ts` | Zod schema of the request body |
| `*.controller.ts` | Reads the request, calls the service, sends the response |
| `*.services.ts` | Database work and business logic |
| `*.interface.ts` | TypeScript types of the request body |

### Layers

| Layer | Folder | Job | Talks to DB? |
| --- | --- | --- | --- |
| Transport | `module/*`, `middleWares/` | HTTP routes, validation, responses | through services |
| Domain | `domain/` | Pure rules: what is safe, who goes next, accept or reject a command | No |
| Runtime | `runtime/signalEngine.ts` | Runs the rules for every junction, timers, saving, ACK handling | Yes |
| Controller adapter | `controllerAdapter/fakePlc.ts` | Sends commands to the light, gets ACK / NACK back | No |
| Persistence | `prisma/`, `lib/prisma.ts` | PostgreSQL tables | Yes |

Because the domain has no DB and no timers, the rules are easy to test. To use a real PLC, only `fakePlc.ts` needs to be replaced.

---

## 4. Database Tables

### `junctions`

| Field | Meaning |
| --- | --- |
| `name`, `directions` | Junction name (unique) and its directions |
| `yellowMs`, `allRedMs`, `minGreenMs`, `maxGreenMs`, `ackTimeoutMs` | Timings (default 5000, 2000, 10000, 60000, 3000) |
| `mode` | `AUTOMATIC`, `MANUAL`, `EMERGENCY` or `DEGRADED` |
| `stage`, `activeDirection` | Current stage (`GREEN`, `YELLOW`, `ALL_RED`) and its direction |
| `nextDirection` | Direction planned to get green after yellow and all red |
| `stageStartedAt` | When the controller confirmed this stage (set on ACK) |
| `desiredSignals` | What the server wants (saved when the command is sent) |
| `actualSignals` | What the controller confirmed (saved on ACK) |
| `pendingCommand` | Command sent but not ACKed yet: `{ commandId, signals }` |
| `controllerStatus`, `degradedReason` | `ONLINE` / `OFFLINE`, and why the junction is degraded |
| `manualOverride` | `{ direction, operatorId, expiresAt }` or `null` |
| `lastServedAt` | Last green time of every direction (used for starvation) |
| `version` | Optimistic lock, +1 on every engine save |

### `vehicles`

One row per vehicle per junction (`junctionId + vehicleId` is unique).
`status` is `WAITING` or `CLEARED`; `lastSequenceNo` is the newest sequence number seen.
Cleared rows are kept, so an old event that comes late can be detected and ignored.

### `telemetry_events`

Every sensor event. `eventId` is the primary key, so the same event can never be saved twice.
`outcome` is `APPLIED`, `STALE_IGNORED` or `IGNORED`. `occurredAt` is the sensor time; `receivedAt` is the server time.

### `audit_logs`

Everything that happened: `eventType`, `direction`, `mode`, `actor` (ENGINE, SENSOR, CONTROLLER, OPERATOR or an operator id), `message`, `details`, `createdAt`.

---

## 5. Response Format

**Success**

```json
{
  "success": true,
  "statusCode": 200,
  "message": "Junction get Successfully",
  "data": { },
  "meta": { "page": 1, "limit": 20, "total": 57, "totalPages": 3 }
}
```

`meta` is only sent by the history API.

**Error**

```json
{
  "success": false,
  "statusCode": 409,
  "name": "Error",
  "message": "Manual override already running by op-1 for EAST",
  "error": "<stack trace, only in development>"
}
```

| Status | When |
| --- | --- |
| 400 | Validation error, broken JSON, direction not in this junction |
| 404 | Junction not found, unknown route |
| 409 | Duplicate junction name, operator command rejected, duplicate key |
| 500 | Unexpected error |

---

## 6. API Reference

Base URL: `http://localhost:8000/api`

| # | Method | Route | Job |
| --- | --- | --- | --- |
| 1 | POST | `/junctions` | Create a junction |
| 2 | GET | `/junctions` | List all junctions |
| 3 | GET | `/junctions/:id` | Current state of one junction + queues |
| 4 | GET | `/junctions/:id/history` | Audit log with filters and pagination |
| 5 | POST | `/telemetry/events` | Sensor event: vehicle arrived / cleared |
| 6 | POST | `/controller/ack` | Set how the (fake) light answers: ACK, NACK, OFFLINE, DELAYED_ACK |
| 7 | POST | `/junctions/:id/commands` | Operator command: manual green / return to automatic |

### 6.1 `POST /api/junctions` – Create junction

**Body**

| Field | Type | Required | Rule |
| --- | --- | --- | --- |
| `name` | string | yes | 2–50 characters, unique (case is ignored) |
| `directions` | string[] | no | At least 2, no repeat, from `NORTH SOUTH EAST WEST`. Default: all 4 |

```json
{ "name": "Junction B", "directions": ["NORTH", "SOUTH", "EAST", "WEST"] }
```

**Response 201**: the new junction. It starts with `mode: AUTOMATIC`, `stage: ALL_RED`, all signals `RED` and default timings. The audit log gets `JUNCTION_CREATED`.

**Errors**: 400 validation, 409 `Junction with this name already exist`.

### 6.2 `GET /api/junctions` – List junctions

**Response 200**

```json
{
  "data": [
    {
      "id": "<junction-id>",
      "name": "Junction A",
      "directions": ["NORTH", "SOUTH", "EAST", "WEST"],
      "mode": "AUTOMATIC",
      "stage": "GREEN",
      "activeDirection": "NORTH",
      "controllerStatus": "ONLINE",
      "createdAt": "2026-12-06T12:00:00.000Z",
      "_count": { "vehicles": 3 }
    }
  ]
}
```

`_count.vehicles` = number of vehicles waiting now.

### 6.3 `GET /api/junctions/:id` – Junction state

**Response 200**: all junction fields plus `queues`.

```json
{
  "data": {
    "id": "<junction-id>",
    "name": "Junction A",
    "mode": "MANUAL",
    "stage": "GREEN",
    "activeDirection": "EAST",
    "desiredSignals": { "NORTH": "RED", "SOUTH": "RED", "EAST": "GREEN", "WEST": "RED" },
    "actualSignals":  { "NORTH": "RED", "SOUTH": "RED", "EAST": "GREEN", "WEST": "RED" },
    "pendingCommand": null,
    "controllerStatus": "ONLINE",
    "degradedReason": null,
    "manualOverride": { "direction": "EAST", "operatorId": "op-1", "expiresAt": "2026-12-07T10:01:00.000Z" },
    "version": 128,
    "queues": {
      "NORTH": { "count": 1, "vehicles": [ { "vehicleId": "N-1", "vehicleType": "TRUCK", "direction": "NORTH", "arrivedAt": "..." } ] },
      "SOUTH": { "count": 0, "vehicles": [] },
      "EAST":  { "count": 0, "vehicles": [] },
      "WEST":  { "count": 0, "vehicles": [] }
    }
  }
}
```

If `desiredSignals` and `actualSignals` are different, the light has not confirmed the last command yet (`pendingCommand` is set).

**Errors**: 404 `Junction not found`.

### 6.4 `GET /api/junctions/:id/history` – Audit log

**Query (all optional)**

| Query | Default | Meaning |
| --- | --- | --- |
| `page` | 1 | Page number |
| `limit` | 20 | 1–100 |
| `sortOrder` | `desc` | `asc` = oldest first, `desc` = newest first |
| `eventType` | – | e.g. `MANUAL_GREEN_REQUEST`, `DEGRADED` |
| `direction` | – | `NORTH`, `SOUTH`, `EAST`, `WEST` |
| `mode` | – | `AUTOMATIC`, `MANUAL`, `EMERGENCY`, `DEGRADED` |

Example: `/api/junctions/<id>/history?eventType=COMMAND_REJECTED&limit=10`

**Response 200**

```json
{
  "data": [
    {
      "id": 812,
      "junctionId": "<junction-id>",
      "eventType": "COMMAND_REJECTED",
      "direction": null,
      "mode": "MANUAL",
      "actor": "op-2",
      "message": "Manual override already running by op-1 for EAST",
      "details": { "command": "MANUAL_GREEN_REQUEST", "direction": "SOUTH", "operatorId": "op-2", "durationMs": 60000 },
      "createdAt": "2026-12-07T10:00:05.000Z"
    }
  ],
  "meta": { "page": 1, "limit": 10, "total": 1, "totalPages": 1 }
}
```

**Errors**: 400 wrong `direction` / `mode`, 404 junction not found.

### 6.5 `POST /api/telemetry/events` – Sensor event

**Body**

| Field | Type | Rule |
| --- | --- | --- |
| `event_id` | string | Unique id of this event (used to stop duplicates) |
| `event_type` | string | `VEHICLE_ARRIVED` or `VEHICLE_CLEARED` |
| `junction_id` | string | Junction id |
| `direction` | string | Must be a direction of this junction |
| `vehicle_id` | string | Vehicle id |
| `vehicle_type` | string | `EMERGENCY`, `TRUCK`, `FORKLIFT`, `EMPLOYEE_VEHICLE` |
| `sequence_no` | number | Whole number ≥ 0, grows for every event of the same vehicle |
| `timestamp` | string | ISO date, e.g. `2026-12-07T10:00:00Z` |

```json
{
  "event_id": "evt-1001",
  "event_type": "VEHICLE_ARRIVED",
  "junction_id": "<junction-id>",
  "direction": "NORTH",
  "vehicle_id": "TRUCK-7",
  "vehicle_type": "TRUCK",
  "sequence_no": 1,
  "timestamp": "2026-12-07T10:00:00Z"
}
```

**What happens to the event (outcome)**

| Situation | Outcome | Queue changes? |
| --- | --- | --- |
| `sequence_no` ≤ the newest one already saved for this vehicle | `STALE_IGNORED` | No |
| ARRIVED, vehicle not waiting | `APPLIED` (joins queue) | Yes |
| ARRIVED, vehicle already waiting | `IGNORED` | No |
| CLEARED, vehicle waiting | `APPLIED` (leaves queue) | Yes |
| CLEARED, vehicle not waiting | `IGNORED` | No |

Every event is saved with its outcome and written to the audit log (actor `SENSOR`). Only `APPLIED` events wake up the signal engine.

**Response**

- 201 `Event processed (APPLIED)`: `data` is the saved event.
- 200 `Duplicate event, already processed`: same `event_id` came before, nothing changes.

**Errors**: 400 validation / direction not in junction, 404 junction not found.

### 6.6 `POST /api/controller/ack` – Set how the light answers

The fake light normally answers **ACK** after 300 ms. This API changes how it answers **the next commands** of one junction (for testing faults).

**Body**

| Field | Type | Rule |
| --- | --- | --- |
| `junction_id` | string | Junction id |
| `response` | string | `ACK`, `NACK`, `OFFLINE`, `DELAYED_ACK` |
| `delay_ms` | number | Optional, 0–60000. Only for `DELAYED_ACK` (default 5000) |

```json
{ "junction_id": "<junction-id>", "response": "DELAYED_ACK", "delay_ms": 5000 }
```

| Response | What the light does | Result |
| --- | --- | --- |
| `ACK` | Answers ACK after 300 ms | Normal. If the junction is DEGRADED, **recovery starts** |
| `NACK` | Answers NACK | Junction → DEGRADED (`controllerStatus: ONLINE`) |
| `OFFLINE` | Never answers | ACK timeout → DEGRADED (`controllerStatus: OFFLINE`) |
| `DELAYED_ACK` | Answers ACK after `delay_ms` | If `delay_ms` > ack timeout (3000): DEGRADED, and the late ACK is logged as `CONTROLLER_REPLY_IGNORED` |

**Response 200**

```json
{
  "message": "Controller will answer ACK after 5000 ms",
  "data": { "junction_id": "<junction-id>", "response": "DELAYED_ACK", "delay_ms": 5000, "recovery_started": false }
}
```

The setting is written to the audit log (`CONTROLLER_RESPONSE_SET`). It is kept in memory, so after a restart the light answers ACK again.

**Errors**: 400 validation, 404 junction not found.

### 6.7 `POST /api/junctions/:id/commands` – Operator command

**Body**

| Field | Type | Required | Rule |
| --- | --- | --- | --- |
| `command` | string | yes | `MANUAL_GREEN_REQUEST` or `RETURN_TO_AUTOMATIC` |
| `direction` | string | only for `MANUAL_GREEN_REQUEST` | Must be a direction of this junction |
| `operator_id` | string | yes | Who sends the command |
| `duration_ms` | number | no | 10000–600000, default 60000 |

```json
{ "command": "MANUAL_GREEN_REQUEST", "direction": "EAST", "operator_id": "op-1", "duration_ms": 60000 }
```

```json
{ "command": "RETURN_TO_AUTOMATIC", "operator_id": "op-2" }
```

**Rules (policies)**

| Situation | Result |
| --- | --- |
| Manual green, nothing running | 200, manual starts until `now + duration_ms` |
| Manual green, **another operator's** manual is running | 409 `Manual override already running by op-1 for EAST` (first one wins) |
| Manual green, **own** manual is running | 200, direction / time is changed |
| Manual green while an emergency vehicle is waiting | 409 `Emergency vehicle in progress, manual green is not allowed` |
| Manual green while DEGRADED | 409 `Junction is DEGRADED, manual green is not allowed` |
| Return to automatic, manual running | 200, any operator can end it (always safe) |
| Return to automatic, nothing running | 200 `No manual override running, junction stays automatic` |
| Return to automatic while DEGRADED | 200 `Junction is DEGRADED, recovery started` |
| Emergency vehicle arrives during manual | Manual is cancelled at once (`MANUAL_CANCELLED`), emergency goes first |
| Manual time is over | `MANUAL_EXPIRED`, junction goes back to AUTOMATIC |

Manual green never skips safety: the current green still finishes its minimum green time, then yellow and all red.

**Response 200**

```json
{
  "message": "Manual green for EAST accepted until 2026-12-07T10:01:00.000Z",
  "data": {
    "junction_id": "<junction-id>",
    "command": "MANUAL_GREEN_REQUEST",
    "manual_override": { "direction": "EAST", "operatorId": "op-1", "expiresAt": "2026-12-07T10:01:00.000Z" },
    "recovery_started": false
  }
}
```

**Errors**: 400 validation / direction not in junction, 404 junction not found, 409 rejected (table above) or `Junction is busy right now, try again`.

---

## 7. Signal Engine Flow

### 7.1 Who runs when

| Trigger | What runs |
| --- | --- |
| Server starts | `signalEngine.start()`: for every junction, resend the pending command or run `step()` |
| Telemetry event `APPLIED` | `notifyJunction(id)` → `step()` |
| Operator command saved | `notifyJunction(id)` → `step()` |
| Timer (`CHECK_LATER`, manual end) | `step()` |
| Light answers | `onControllerReply()` → save → `step()` |
| ACK timer runs out | `onAckTimeout()` → DEGRADED |
| Controller set to ACK while DEGRADED / return to automatic while DEGRADED | `recoverJunction()` |

There is no loop and no `sleep`. Every junction has one check timer and one ACK timer.

### 7.2 `step(junctionId)`

```
step(junction)
 ├─ junction DEGRADED or waiting for ACK?  → stop
 ├─ load waiting vehicles (oldest first)
 ├─ manual running + emergency waiting?    → clear manual (MANUAL_CANCELLED) → step again
 ├─ manual time over?                      → clear manual (MANUAL_EXPIRED)   → step again
 ├─ work out mode: EMERGENCY > MANUAL > AUTOMATIC
 │    changed? → save (MODE_CHANGED) → step again
 └─ domain: decideNextStep(junction, vehicles, now)
       ├─ WAIT         → do nothing (if manual running, check again when it ends)
       ├─ CHECK_LATER  → set timer, step again later
       └─ CHANGE       → changeLight(stage, direction)
```

### 7.3 `decideNextStep` rules (domain)

**YELLOW stage**: wait `yellowMs`, then `ALL_RED`.

**ALL_RED stage**: wait `allRedMs`, then choose the next green:

1. Direction of a waiting emergency vehicle
2. Manual override direction
3. Planned `nextDirection` (if it still has vehicles)
4. Highest score

Nobody waiting → stay all red.

**GREEN stage** (first matching rule wins):

| # | Rule | Result |
| --- | --- | --- |
| 1 | Emergency vehicle in another direction | YELLOW now (min green skipped) |
| 2 | Emergency vehicle in this direction | Stay green |
| 3 | Manual direction is this direction | Stay green |
| 4 | Manual direction is another direction | After min green → YELLOW |
| 5 | Nobody waiting in other directions | Stay green |
| 6 | Min green not over | Check again later |
| 7 | This direction's queue is empty | YELLOW |
| 8 | Max green reached | YELLOW |
| 9 | Another direction has a higher score | YELLOW |
| 10 | Otherwise | Check again after 1 second |

### 7.4 Score

```
score = waiting vehicles × 10
      + top priority × 15        (EMERGENCY 4, TRUCK 3, FORKLIFT 2, EMPLOYEE_VEHICLE 1)
      + oldest wait in seconds   (max 120)
      + 1000 if this direction had no green for 90 seconds (starvation guard)
```

### 7.5 Sending a command and the ACK

```
changeLight(stage, direction)
 ├─ make signals (active direction gets the color, others RED)
 ├─ safety check: allowed order (GREEN→YELLOW→ALL_RED→GREEN) + no conflicting green
 │     unsafe → error, nothing is sent
 ├─ save in one transaction (only if version is same):
 │     stage, activeDirection, desiredSignals, pendingCommand {commandId, signals}
 │     + audit log SIGNAL_COMMAND_SENT
 │     version changed → step again with fresh data
 └─ sendToLight: start ACK timer (ackTimeoutMs) + fakePlc.sendCommand()

light answers (onControllerReply)
 ├─ commandId does not match pendingCommand → CONTROLLER_REPLY_IGNORED (late reply)
 ├─ NACK → DEGRADED (controllerStatus ONLINE)
 └─ ACK  → actualSignals = command signals, pendingCommand = null,
           stageStartedAt = now, lastServedAt updated (if green)
           + CONTROLLER_ACK (or RECOVERED if junction was DEGRADED)
           version changed → read again and retry
           → step()

ACK timer runs out (onAckTimeout)
 └─ same command still pending → DEGRADED (controllerStatus OFFLINE)
```

The stage timers (min green, yellow, all red) start from `stageStartedAt`, which is set **only after ACK**, so a light that has not confirmed yet is never treated as changed.

**One full cycle (example)**

```
NORTH GREEN (confirmed), min green over, EAST has higher score
 → NORTH YELLOW command sent → ACK after 300 ms → wait 5 s
 → ALL_RED command sent      → ACK               → wait 2 s
 → EAST GREEN command sent   → ACK               → lastServedAt.EAST = now
```

### 7.6 DEGRADED and recovery

```
goDegraded(reason)
 ├─ stop both timers of the junction
 ├─ save: mode DEGRADED, stage ALL_RED, all signals RED, degradedReason,
 │        controllerStatus, pendingCommand = null, manualOverride = null
 │        + audit log DEGRADED
 └─ fakePlc.sendFailSafe(all red)   (straight to red, no yellow: safety first)

recoverJunction()   (from controller ACK setting or RETURN_TO_AUTOMATIC)
 ├─ only if DEGRADED and no command pending
 ├─ save pendingCommand = ALL_RED  + RECOVERY_STARTED
 └─ send to light → ACK → mode AUTOMATIC + RECOVERED → step()
```

While DEGRADED, `step()` does nothing and manual green is rejected.

### 7.7 State machine

```
Stages
  GREEN ──► YELLOW ──► ALL_RED ──► GREEN
  any stage ──(NACK / no ACK)──► ALL_RED  (DEGRADED, fail safe)

Modes   (priority: DEGRADED > EMERGENCY > MANUAL > AUTOMATIC)
  AUTOMATIC ──manual accepted──► MANUAL ──return / expired──► AUTOMATIC
  AUTOMATIC ──emergency waiting──► EMERGENCY ──emergency cleared──► AUTOMATIC
  MANUAL ──emergency arrives (manual cancelled)──► EMERGENCY
  any mode ──NACK / ACK timeout──► DEGRADED
  DEGRADED ──recovery ACK──► AUTOMATIC
```

### 7.8 Concurrency

- **Optimistic locking**: every engine save is `updateMany where { id, version }` with `version + 1`, inside one transaction together with its audit log. If two saves race, only one wins; the other reads the junction again and retries:
  - `step()` / `changeLight()` → run `step()` again
  - ACK save → retry the ACK
  - operator command → retry up to 5 times, then `409 Junction is busy right now, try again`
- **Commands wait for ACK**: while `pendingCommand` is set, `step()` does nothing, so two commands can never be sent at the same time.
- **Late replies**: every command has a `commandId`. A reply for an old command is only logged and changes nothing.
- **Duplicate events**: `event_id` is the primary key of `telemetry_events`. The same event is processed only once.
- **Out-of-order events**: `sequence_no` lower than or equal to the saved one → `STALE_IGNORED`.
- **Timers**: one check timer and one separate ACK timer per junction. A new timer replaces the old one.
- **Operator race**: if many operators send manual green at the same moment, only one operator wins; the others get 409.

### 7.9 Crash recovery

All state lives in PostgreSQL: signals, stage, `stageStartedAt`, `pendingCommand`, `manualOverride`, `lastServedAt` and the audit log.

When the server starts again, `signalEngine.start()` checks every junction:

| Saved state | What happens |
| --- | --- |
| `pendingCommand` is set (killed after sending, before ACK) | The same command (same `commandId`) is sent again and the ACK timer starts again. No ACK → DEGRADED (all red). |
| No pending command | `step()` runs. Timers continue from the saved `stageStartedAt`; time already over → acts at once. |
| Manual override saved | Continues; `expiresAt` is an absolute time, so it still ends on time. |
| DEGRADED | Stays DEGRADED until recovery is started from the API. |

The light only changes after a saved command, and timers only count after ACK, so a crash in the middle never makes two directions green.

---

## 8. API Data Flow

### Telemetry event

```
POST /api/telemetry/events
 → zodValidation (400 if wrong)
 → telemetry.controller
 → telemetry.services
     ├─ junction exists? (404)   direction in junction? (400)
     ├─ same event_id saved before? → 200 duplicate, stop
     ├─ read vehicle row
     ├─ telemetry.domain → APPLIED / STALE_IGNORED / IGNORED
     ├─ transaction: create / update vehicle + save event + audit log
     └─ APPLIED → signalEngine.notifyJunction()  (engine works in the background)
 → 201 response
```

### Operator command

```
POST /api/junctions/:id/commands
 → zodValidation (400)
 → junction.controller
 → junction.services
     ├─ junction exists? (404)   direction in junction? (400)
     ├─ make command (duration default 60000)
     └─ signalEngine.handleCommand()
          ├─ read junction + count waiting emergency vehicles
          ├─ signal.domain.decideCommand() → accept / reject
          ├─ rejected            → audit COMMAND_REJECTED → 409
          ├─ DEGRADED + return   → audit + recoverJunction() → 200
          └─ accepted            → save manualOverride (version check, retry)
                                    + audit log → notifyJunction() → 200
```

### Controller ACK setting

```
POST /api/controller/ack
 → zodValidation (400)
 → controllerAck.controller
 → controllerAck.services
     ├─ junction exists? (404)
     ├─ fakePlc.setResponse()  (memory, used for next commands)
     ├─ audit CONTROLLER_RESPONSE_SET
     └─ ACK and junction DEGRADED → signalEngine.recoverJunction()
 → 200 response
```

### Read APIs

```
GET /api/junctions              → junction list + waiting vehicle count
GET /api/junctions/:id          → junction row + waiting vehicles grouped by direction
GET /api/junctions/:id/history  → audit_logs with filters + pagination meta
```

These only read; they never change state.

---

## 9. Audit Log Event Types

| Event type | Actor | When |
| --- | --- | --- |
| `JUNCTION_CREATED` | OPERATOR | Junction created |
| `VEHICLE_ARRIVED` / `VEHICLE_CLEARED` | SENSOR | Telemetry event (with outcome) |
| `SIGNAL_COMMAND_SENT` | ENGINE | Command sent to the light (with reason) |
| `CONTROLLER_ACK` | ENGINE | Light confirmed the command |
| `CONTROLLER_REPLY_IGNORED` | CONTROLLER | Late or unknown reply |
| `CONTROLLER_RESPONSE_SET` | CONTROLLER | Light answer setting changed |
| `MODE_CHANGED` | ENGINE | Mode changed |
| `DEGRADED` | ENGINE | NACK or ACK timeout, all red |
| `RECOVERY_STARTED` / `RECOVERED` | ENGINE | Recovery asked / confirmed |
| `MANUAL_GREEN_REQUEST` / `RETURN_TO_AUTOMATIC` | operator id | Operator command accepted |
| `COMMAND_REJECTED` | operator id | Operator command rejected |
| `MANUAL_EXPIRED` / `MANUAL_CANCELLED` | ENGINE | Manual ended by time / by emergency |

---

## 10. Known Limitations

- **ACK timeout includes the DB save time** of the reply. On a slow remote database (about 2 s on Neon) a correct ACK can be counted as late and the junction can go DEGRADED. Fix: stop the ACK timer as soon as the reply arrives, before saving.
- **Same vehicle, two events at the exact same moment**: both requests can read the vehicle before either one writes. One may fail with `409 Duplicate key Error`, or one update may overwrite the other. The same `event_id` sent twice at the exact same moment also returns 409 instead of 200. Fix: row lock or a per-vehicle queue.
- **Fake light settings are kept in memory** and reset to ACK on restart.
- **No authentication**: `operator_id` is trusted as sent.
- **One server process**: engine timers live in memory. Running several server instances would need a leader or a DB lock.
- **No push updates**: clients poll `GET /api/junctions/:id` (no SSE / WebSocket yet).
