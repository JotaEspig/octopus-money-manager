PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_trades` (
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
	`account_id` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` text,
	PRIMARY KEY(`user_id`, `id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`,`symbol`) REFERENCES `instruments`(`user_id`,`symbol`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`,`account_id`) REFERENCES `accounts`(`user_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_trades`("user_id", "id", "date", "kind", "symbol", "quantity", "unit_price", "currency", "fees", "fx_rate", "note", "account_id", "created_at", "updated_at", "deleted_at") SELECT "user_id", "id", "date", "kind", "symbol", "quantity", "unit_price", "currency", "fees", "fx_rate", "note", NULL, "created_at", "updated_at", "deleted_at" FROM `trades`;--> statement-breakpoint
DROP TABLE `trades`;--> statement-breakpoint
ALTER TABLE `__new_trades` RENAME TO `trades`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `trades_by_date` ON `trades` (`user_id`,`date`);