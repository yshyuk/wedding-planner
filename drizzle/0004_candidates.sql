CREATE TABLE `candidates` (
	`id` text PRIMARY KEY NOT NULL,
	`stage` text NOT NULL,
	`name_key` text NOT NULL,
	`data_json` text NOT NULL,
	`interest` text DEFAULT 'none' NOT NULL,
	`last_result_id` text NOT NULL,
	`last_researched_at` integer NOT NULL,
	`updated_by` text,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `candidates_stage_name_key_idx` ON `candidates` (`stage`,`name_key`);--> statement-breakpoint
CREATE TABLE `price_marks` (
	`id` text PRIMARY KEY NOT NULL,
	`candidate_id` text NOT NULL,
	`hall_name` text NOT NULL,
	`kind` text NOT NULL,
	`season` text NOT NULL,
	`condition` text DEFAULT '' NOT NULL,
	`amount_krw` integer,
	`amount_max_krw` integer,
	`mark` text NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`quote_id` text,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `price_marks_candidate_idx` ON `price_marks` (`candidate_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `research_results` (
	`id` text PRIMARY KEY NOT NULL,
	`stage` text NOT NULL,
	`request_id` text NOT NULL,
	`attempt_id` text NOT NULL,
	`summary` text NOT NULL,
	`stats_json` text NOT NULL,
	`raw_json` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `research_results_stage_created_idx` ON `research_results` (`stage`,`created_at`);--> statement-breakpoint
CREATE INDEX `research_results_request_idx` ON `research_results` (`request_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `research_results_attempt_idx` ON `research_results` (`attempt_id`);