CREATE TABLE `stages` (
	`key` text PRIMARY KEY NOT NULL,
	`status` text DEFAULT 'not_started' NOT NULL,
	`budget_krw` integer,
	`guide_json` text,
	`updated_by` text,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `wedding` (
	`id` integer PRIMARY KEY NOT NULL,
	`period_start` text,
	`period_end` text,
	`confirmed_date` text,
	`regions_json` text DEFAULT '[]' NOT NULL,
	`guest_count` integer,
	`total_budget_krw` integer,
	`taste_memo` text DEFAULT '' NOT NULL,
	`updated_by` text,
	`updated_at` integer NOT NULL
);
