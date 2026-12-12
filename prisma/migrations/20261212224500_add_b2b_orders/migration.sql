-- CreateEnum
CREATE TYPE "B2BOrderStatus" AS ENUM ('PENDING', 'CONFIRMED', 'DELIVERED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "B2BPaymentStatus" AS ENUM ('UNPAID', 'INVOICED', 'PARTIALLY_PAID', 'PAID');

-- CreateEnum
CREATE TYPE "B2BUnitType" AS ENUM ('BOTTLE', 'CRATE', 'KEG', 'UNIT');

-- CreateTable
CREATE TABLE "B2BOrder" (
    "id" TEXT NOT NULL,
    "orderNumber" TEXT,
    "companyName" TEXT NOT NULL,
    "contactName" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "vatNumber" TEXT,
    "deliveryAddress" TEXT,
    "deliveryMethod" TEXT NOT NULL DEFAULT 'DELIVERY',
    "orderDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deliveryDate" TIMESTAMP(3),
    "status" "B2BOrderStatus" NOT NULL DEFAULT 'PENDING',
    "paymentStatus" "B2BPaymentStatus" NOT NULL DEFAULT 'UNPAID',
    "paymentMethod" TEXT,
    "invoiceNumber" TEXT,
    "totalAmount" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "amountPaid" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "stockDeducted" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "B2BOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "B2BOrderItem" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "unitType" "B2BUnitType" NOT NULL DEFAULT 'BOTTLE',
    "quantity" INTEGER NOT NULL,
    "bottlesPerUnit" INTEGER NOT NULL DEFAULT 1,
    "unitPrice" DOUBLE PRECISION NOT NULL,
    "btwCategory" INTEGER NOT NULL DEFAULT 21,

    CONSTRAINT "B2BOrderItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "B2BOrder_orderNumber_key" ON "B2BOrder"("orderNumber");

-- CreateIndex
CREATE INDEX "B2BOrder_status_idx" ON "B2BOrder"("status");

-- CreateIndex
CREATE INDEX "B2BOrder_orderDate_idx" ON "B2BOrder"("orderDate");

-- CreateIndex
CREATE INDEX "B2BOrderItem_orderId_idx" ON "B2BOrderItem"("orderId");

-- CreateIndex
CREATE INDEX "B2BOrderItem_productId_idx" ON "B2BOrderItem"("productId");

-- AddForeignKey
ALTER TABLE "B2BOrderItem" ADD CONSTRAINT "B2BOrderItem_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "B2BOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "B2BOrderItem" ADD CONSTRAINT "B2BOrderItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
