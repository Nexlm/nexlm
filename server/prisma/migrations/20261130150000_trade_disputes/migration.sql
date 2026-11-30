-- CreateEnum
CREATE TYPE "DisputeResolution" AS ENUM ('RELEASED_TO_BUYER', 'REFUNDED_TO_SELLER');

-- AlterEnum
ALTER TYPE "TradeStatus" ADD VALUE 'DISPUTED';

-- AlterTable
ALTER TABLE "Trade" ADD COLUMN     "disputeReason" TEXT,
ADD COLUMN     "disputedAt" TIMESTAMP(3),
ADD COLUMN     "disputedById" TEXT,
ADD COLUMN     "resolution" "DisputeResolution",
ADD COLUMN     "resolutionNote" TEXT,
ADD COLUMN     "resolvedAt" TIMESTAMP(3),
ADD COLUMN     "resolvedById" TEXT;

