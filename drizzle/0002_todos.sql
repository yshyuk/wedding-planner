CREATE TABLE `todos` (
	`id` text PRIMARY KEY NOT NULL,
	`stage_key` text NOT NULL,
	`text` text NOT NULL,
	`due_months_before` integer,
	`done` integer DEFAULT false NOT NULL,
	`assignee` text,
	`memo` text DEFAULT '' NOT NULL,
	`sort` integer NOT NULL,
	`updated_by` text,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `todos_stage_sort_idx` ON `todos` (`stage_key`,`sort`);