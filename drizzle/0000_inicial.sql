CREATE TABLE `accounts` (
	`user_id` text NOT NULL,
	`id` text NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`group_name` text DEFAULT '' NOT NULL,
	`closing_day` integer,
	`due_day` integer,
	`linked_account_id` text,
	`currency` text DEFAULT 'BRL' NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`archived_at` text,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`user_id`, `id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`,`linked_account_id`) REFERENCES `accounts`(`user_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `allocation_targets` (
	`user_id` text NOT NULL,
	`dimension` text NOT NULL,
	`key` text NOT NULL,
	`target` real NOT NULL,
	PRIMARY KEY(`user_id`, `dimension`, `key`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `categories` (
	`user_id` text NOT NULL,
	`id` text NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`parent_id` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`archived_at` text,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`user_id`, `id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`,`parent_id`) REFERENCES `categories`(`user_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `cdi_rates` (
	`date` text PRIMARY KEY NOT NULL,
	`rate_daily` real NOT NULL
);
--> statement-breakpoint
CREATE TABLE `drive_backup` (
	`user_id` text PRIMARY KEY NOT NULL,
	`connected_at` text NOT NULL,
	`folder_id` text,
	`last_backup_at` text,
	`last_file_id` text,
	`last_error` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `fixed_income_terms` (
	`user_id` text NOT NULL,
	`symbol` text NOT NULL,
	`issuer` text DEFAULT '' NOT NULL,
	`indexer` text NOT NULL,
	`rate` real NOT NULL,
	`issue_date` text NOT NULL,
	`maturity` text,
	`daily_liquidity` integer DEFAULT false NOT NULL,
	`fgc` integer DEFAULT false NOT NULL,
	PRIMARY KEY(`user_id`, `symbol`),
	FOREIGN KEY (`user_id`,`symbol`) REFERENCES `instruments`(`user_id`,`symbol`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `fx_rates` (
	`currency` text NOT NULL,
	`date` text NOT NULL,
	`rate_brl` real NOT NULL,
	`source` text NOT NULL,
	PRIMARY KEY(`currency`, `date`)
);
--> statement-breakpoint
CREATE TABLE `instruments` (
	`user_id` text NOT NULL,
	`symbol` text NOT NULL,
	`kind` text NOT NULL,
	`name` text NOT NULL,
	`asset_class` text NOT NULL,
	`currency` text NOT NULL,
	`exchange` text DEFAULT '' NOT NULL,
	`broker` text DEFAULT '' NOT NULL,
	`objective` text DEFAULT '' NOT NULL,
	`series_key` text,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`user_id`, `symbol`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`series_key`) REFERENCES `market_series`(`key`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `ipca_rates` (
	`month` text PRIMARY KEY NOT NULL,
	`rate_monthly` real NOT NULL,
	`provisional` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE `job_state` (
	`user_id` text NOT NULL,
	`job` text NOT NULL,
	`done_until` text,
	`dirty_from` text,
	`last_run_at` text,
	`last_error` text,
	PRIMARY KEY(`user_id`, `job`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `legacy_history` (
	`user_id` text NOT NULL,
	`date` text NOT NULL,
	`total_brl` real NOT NULL,
	`parts` text NOT NULL,
	PRIMARY KEY(`user_id`, `date`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `market_prices` (
	`series_key` text NOT NULL,
	`date` text NOT NULL,
	`close` real NOT NULL,
	`source` text NOT NULL,
	`fetched_at` text NOT NULL,
	PRIMARY KEY(`series_key`, `date`),
	FOREIGN KEY (`series_key`) REFERENCES `market_series`(`key`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `market_series` (
	`key` text PRIMARY KEY NOT NULL,
	`provider_symbol` text NOT NULL,
	`currency` text NOT NULL,
	`unit_scale` real DEFAULT 1 NOT NULL,
	`fetched_until` text,
	`last_error` text
);
--> statement-breakpoint
CREATE TABLE `portfolio_snapshot_parts` (
	`user_id` text NOT NULL,
	`date` text NOT NULL,
	`dimension` text NOT NULL,
	`key` text NOT NULL,
	`value_brl` real NOT NULL,
	PRIMARY KEY(`user_id`, `date`, `dimension`, `key`),
	FOREIGN KEY (`user_id`,`date`) REFERENCES `portfolio_snapshots`(`user_id`,`date`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `portfolio_snapshots` (
	`user_id` text NOT NULL,
	`date` text NOT NULL,
	`total_brl` real NOT NULL,
	`estimated` integer DEFAULT false NOT NULL,
	`provisional` integer DEFAULT false NOT NULL,
	PRIMARY KEY(`user_id`, `date`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `recurrences` (
	`user_id` text NOT NULL,
	`id` text NOT NULL,
	`kind` text NOT NULL,
	`frequency` text NOT NULL,
	`account_id` text NOT NULL,
	`to_account_id` text,
	`category_id` text,
	`amount_cents` integer NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`next_date` text NOT NULL,
	`end_date` text,
	`active` integer DEFAULT true NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`user_id`, `id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`,`account_id`) REFERENCES `accounts`(`user_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`,`to_account_id`) REFERENCES `accounts`(`user_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`,`category_id`) REFERENCES `categories`(`user_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `trades` (
	`user_id` text NOT NULL,
	`id` text NOT NULL,
	`date` text NOT NULL,
	`kind` text NOT NULL,
	`symbol` text NOT NULL,
	`quantity` real NOT NULL,
	`unit_price` real NOT NULL,
	`currency` text NOT NULL,
	`fees` real DEFAULT 0 NOT NULL,
	`fx_rate` real DEFAULT 1 NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` text,
	PRIMARY KEY(`user_id`, `id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`,`symbol`) REFERENCES `instruments`(`user_id`,`symbol`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `trades_by_date` ON `trades` (`user_id`,`date`);--> statement-breakpoint
CREATE TABLE `transaction_sources` (
	`user_id` text NOT NULL,
	`transaction_id` text NOT NULL,
	`source_uid` text NOT NULL,
	PRIMARY KEY(`user_id`, `transaction_id`, `source_uid`),
	FOREIGN KEY (`user_id`,`transaction_id`) REFERENCES `transactions`(`user_id`,`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `transaction_sources_uid` ON `transaction_sources` (`user_id`,`source_uid`);--> statement-breakpoint
CREATE TABLE `transaction_tags` (
	`user_id` text NOT NULL,
	`transaction_id` text NOT NULL,
	`tag` text NOT NULL,
	PRIMARY KEY(`user_id`, `transaction_id`, `tag`),
	FOREIGN KEY (`user_id`,`transaction_id`) REFERENCES `transactions`(`user_id`,`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `transactions` (
	`user_id` text NOT NULL,
	`id` text NOT NULL,
	`kind` text NOT NULL,
	`date` text NOT NULL,
	`account_id` text NOT NULL,
	`to_account_id` text,
	`category_id` text,
	`amount_cents` integer NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`excluded_from_reports` integer DEFAULT false NOT NULL,
	`installment_group_id` text,
	`installment_number` integer,
	`installment_total` integer,
	`recurrence_id` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` text,
	PRIMARY KEY(`user_id`, `id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`,`account_id`) REFERENCES `accounts`(`user_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`,`to_account_id`) REFERENCES `accounts`(`user_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`,`category_id`) REFERENCES `categories`(`user_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `transactions_by_date` ON `transactions` (`user_id`,`date`);--> statement-breakpoint
CREATE INDEX `transactions_by_account` ON `transactions` (`user_id`,`account_id`,`date`);--> statement-breakpoint
CREATE TABLE `user_settings` (
	`user_id` text NOT NULL,
	`key` text NOT NULL,
	`value` text NOT NULL,
	PRIMARY KEY(`user_id`, `key`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`time_zone` text DEFAULT 'America/Sao_Paulo' NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
