/*
  Warnings:

  - A unique constraint covering the columns `[name]` on the table `junctions` will be added. If there are existing duplicate values, this will fail.

*/
-- CreateIndex
CREATE UNIQUE INDEX "junctions_name_key" ON "junctions"("name");
