-- CreateEnum
CREATE TYPE "Direction" AS ENUM ('NORTH', 'SOUTH', 'EAST', 'WEST');

-- CreateEnum
CREATE TYPE "JunctionMode" AS ENUM ('AUTOMATIC', 'MANUAL', 'EMERGENCY', 'DEGRADED');

-- CreateEnum
CREATE TYPE "SignalStage" AS ENUM ('GREEN', 'YELLOW', 'ALL_RED');

-- CreateEnum
CREATE TYPE "VehicleType" AS ENUM ('EMERGENCY', 'TRUCK', 'FORKLIFT', 'EMPLOYEE_VEHICLE');

-- CreateEnum
CREATE TYPE "VehicleStatus" AS ENUM ('WAITING', 'CLEARED');

-- CreateEnum
CREATE TYPE "ControllerStatus" AS ENUM ('ONLINE', 'OFFLINE');

-- CreateEnum
CREATE TYPE "TelemetryEventType" AS ENUM ('VEHICLE_ARRIVED', 'VEHICLE_CLEARED');

-- CreateEnum
CREATE TYPE "TelemetryOutcome" AS ENUM ('APPLIED', 'STALE_IGNORED', 'IGNORED');

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" SERIAL NOT NULL,
    "junctionId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "direction" "Direction",
    "mode" "JunctionMode" NOT NULL,
    "actor" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "details" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "junctions" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "directions" "Direction"[],
    "yellowMs" INTEGER NOT NULL DEFAULT 5000,
    "allRedMs" INTEGER NOT NULL DEFAULT 2000,
    "minGreenMs" INTEGER NOT NULL DEFAULT 10000,
    "maxGreenMs" INTEGER NOT NULL DEFAULT 60000,
    "ackTimeoutMs" INTEGER NOT NULL DEFAULT 3000,
    "mode" "JunctionMode" NOT NULL DEFAULT 'AUTOMATIC',
    "stage" "SignalStage" NOT NULL DEFAULT 'ALL_RED',
    "activeDirection" "Direction",
    "nextDirection" "Direction",
    "stageStartedAt" TIMESTAMP(3),
    "desiredSignals" JSONB NOT NULL,
    "actualSignals" JSONB NOT NULL,
    "pendingCommand" JSONB,
    "controllerStatus" "ControllerStatus" NOT NULL DEFAULT 'ONLINE',
    "degradedReason" TEXT,
    "manualOverride" JSONB,
    "lastServedAt" JSONB NOT NULL DEFAULT '{}',
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "junctions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "telemetry_events" (
    "eventId" TEXT NOT NULL,
    "junctionId" TEXT NOT NULL,
    "eventType" "TelemetryEventType" NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "vehicleType" "VehicleType" NOT NULL,
    "direction" "Direction" NOT NULL,
    "sequenceNo" INTEGER NOT NULL,
    "outcome" "TelemetryOutcome" NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "telemetry_events_pkey" PRIMARY KEY ("eventId")
);

-- CreateTable
CREATE TABLE "vehicles" (
    "id" TEXT NOT NULL,
    "junctionId" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "direction" "Direction" NOT NULL,
    "vehicleType" "VehicleType" NOT NULL,
    "status" "VehicleStatus" NOT NULL DEFAULT 'WAITING',
    "lastSequenceNo" INTEGER NOT NULL,
    "arrivedAt" TIMESTAMP(3),
    "clearedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vehicles_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "audit_logs_junctionId_createdAt_idx" ON "audit_logs"("junctionId", "createdAt");

-- CreateIndex
CREATE INDEX "audit_logs_junctionId_eventType_idx" ON "audit_logs"("junctionId", "eventType");

-- CreateIndex
CREATE INDEX "telemetry_events_junctionId_receivedAt_idx" ON "telemetry_events"("junctionId", "receivedAt");

-- CreateIndex
CREATE INDEX "vehicles_junctionId_status_idx" ON "vehicles"("junctionId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "vehicles_junctionId_vehicleId_key" ON "vehicles"("junctionId", "vehicleId");

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_junctionId_fkey" FOREIGN KEY ("junctionId") REFERENCES "junctions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "telemetry_events" ADD CONSTRAINT "telemetry_events_junctionId_fkey" FOREIGN KEY ("junctionId") REFERENCES "junctions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_junctionId_fkey" FOREIGN KEY ("junctionId") REFERENCES "junctions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
