CREATE TABLE `workout_fills` (
	`id` text PRIMARY KEY NOT NULL,
	`input` text,
	`result` text,
	`leased_until` integer DEFAULT 0 NOT NULL,
	`limit_bucket` text
);
