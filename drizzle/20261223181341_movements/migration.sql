CREATE TYPE "movement_kind" AS ENUM('receipt', 'write_off');--> statement-breakpoint
CREATE TABLE "movements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"product_id" uuid NOT NULL,
	"kind" "movement_kind" NOT NULL,
	"quantity" numeric(12,3) NOT NULL,
	"stock_level_after" numeric(12,3) NOT NULL,
	"comment" text,
	"recorded_by" uuid NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "movements_quantity_positive" CHECK ("quantity" > 0),
	CONSTRAINT "movements_stock_level_after_non_negative" CHECK ("stock_level_after" >= 0),
	CONSTRAINT "movements_comment_length" CHECK (char_length("comment") <= 500)
);
--> statement-breakpoint
CREATE INDEX "movements_product_recorded_at_idx" ON "movements" ("product_id","recorded_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "movements_recorded_by_idx" ON "movements" ("recorded_by");--> statement-breakpoint
ALTER TABLE "movements" ADD CONSTRAINT "movements_product_id_products_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "movements" ADD CONSTRAINT "movements_recorded_by_workers_id_fkey" FOREIGN KEY ("recorded_by") REFERENCES "workers"("id") ON DELETE RESTRICT;