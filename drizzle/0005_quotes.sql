CREATE TABLE `payments` (
	`id` text PRIMARY KEY NOT NULL,
	`quote_id` text NOT NULL,
	`kind` text NOT NULL,
	`planned_krw` integer NOT NULL,
	`planned_date` text,
	`paid_krw` integer,
	`paid_date` text,
	`created_at` integer NOT NULL,
	CONSTRAINT "payments_paid_has_date" CHECK("payments"."paid_krw" IS NULL OR "payments"."paid_date" IS NOT NULL)
);
--> statement-breakpoint
CREATE INDEX `payments_quote_idx` ON `payments` (`quote_id`);--> statement-breakpoint
CREATE TABLE `quotes` (
	`id` text PRIMARY KEY NOT NULL,
	`stage_key` text NOT NULL,
	`candidate_id` text,
	`vendor_name` text NOT NULL,
	`consulted_at` text,
	`items_json` text DEFAULT '[]' NOT NULL,
	`total_krw` integer,
	`liked` text DEFAULT '' NOT NULL,
	`disliked` text DEFAULT '' NOT NULL,
	`memo` text DEFAULT '' NOT NULL,
	`status` text NOT NULL,
	`contract_date` text,
	`contract_amount_krw` integer,
	`updated_by` text NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "quotes_contract_complete" CHECK("quotes"."status" <> 'contracted' OR ("quotes"."contract_amount_krw" IS NOT NULL AND "quotes"."contract_date" IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX `quotes_stage_idx` ON `quotes` (`stage_key`);