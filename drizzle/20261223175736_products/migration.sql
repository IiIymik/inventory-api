CREATE TYPE "unit" AS ENUM('pcs', 'kg', 'l', 'm');--> statement-breakpoint
CREATE TABLE "products" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"name" text NOT NULL,
	"sku" text NOT NULL,
	"unit" "unit" NOT NULL,
	"stock_level" numeric(12,3) DEFAULT '0' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "products_stock_level_non_negative" CHECK ("stock_level" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "products_sku_lower_idx" ON "products" (lower("sku"));