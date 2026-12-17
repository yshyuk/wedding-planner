CREATE TABLE `research_attempts` (
	`id` text PRIMARY KEY NOT NULL,
	`request_id` text NOT NULL,
	`started_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`ended_at` integer,
	`outcome` text,
	`fail_reason` text,
	`model` text
);
--> statement-breakpoint
CREATE INDEX `research_attempts_request_idx` ON `research_attempts` (`request_id`);--> statement-breakpoint
CREATE TABLE `research_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`stage` text NOT NULL,
	`input_json` text NOT NULL,
	`memo` text DEFAULT '' NOT NULL,
	`status` text NOT NULL,
	`current_attempt_id` text,
	`auto_attempts` integer DEFAULT 0 NOT NULL,
	`fail_reason` text,
	`fail_detail` text DEFAULT '' NOT NULL,
	`requested_by` text NOT NULL,
	`requested_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `research_requests_one_active_idx` ON `research_requests` (`stage`) WHERE status IN ('queued','running');--> statement-breakpoint
CREATE INDEX `research_requests_stage_requested_idx` ON `research_requests` (`stage`,`requested_at`);--> statement-breakpoint
CREATE TABLE `researcher_state` (
	`id` integer PRIMARY KEY NOT NULL,
	`last_seen_at` integer NOT NULL
);
