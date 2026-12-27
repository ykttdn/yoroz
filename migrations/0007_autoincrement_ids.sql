CREATE TABLE `__new_users` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`google_sub` text NOT NULL,
	`email` text NOT NULL,
	`name` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_users`("id", "google_sub", "email", "name", "created_at", "updated_at") SELECT "id", "google_sub", "email", "name", "created_at", "updated_at" FROM `users`;--> statement-breakpoint
CREATE TABLE `__new_categories` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`emoji` text,
	FOREIGN KEY (`user_id`) REFERENCES `__new_users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "categories_kind_check" CHECK("__new_categories"."kind" IN ('expense', 'income'))
);
--> statement-breakpoint
INSERT INTO `__new_categories`("id", "user_id", "name", "kind", "emoji") SELECT "id", "user_id", "name", "kind", "emoji" FROM `categories`;--> statement-breakpoint
DROP INDEX `categories_user_id_id_kind_unique`;--> statement-breakpoint
CREATE UNIQUE INDEX `categories_user_id_id_kind_unique` ON `__new_categories` (`user_id`,`id`,`kind`);--> statement-breakpoint
CREATE TABLE `__new_transactions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`occurred_at` integer NOT NULL,
	`kind` text NOT NULL,
	`amount` integer NOT NULL,
	`category_id` integer,
	`memo` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `__new_users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`,`category_id`,`kind`) REFERENCES `__new_categories`(`user_id`,`id`,`kind`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "transactions_kind_check" CHECK("__new_transactions"."kind" IN ('expense', 'income')),
	CONSTRAINT "transactions_amount_check" CHECK("__new_transactions"."amount" > 0)
);
--> statement-breakpoint
INSERT INTO `__new_transactions`("id", "user_id", "occurred_at", "kind", "amount", "category_id", "memo", "created_at", "updated_at") SELECT "id", "user_id", "occurred_at", "kind", "amount", "category_id", "memo", "created_at", "updated_at" FROM `transactions`;--> statement-breakpoint
DROP TABLE `transactions`;--> statement-breakpoint
DROP TABLE `categories`;--> statement-breakpoint
DROP TABLE `users`;--> statement-breakpoint
ALTER TABLE `__new_users` RENAME TO `users`;--> statement-breakpoint
ALTER TABLE `__new_categories` RENAME TO `categories`;--> statement-breakpoint
ALTER TABLE `__new_transactions` RENAME TO `transactions`;--> statement-breakpoint
CREATE UNIQUE INDEX `users_google_sub_unique` ON `users` (`google_sub`);--> statement-breakpoint
CREATE UNIQUE INDEX `categories_user_id_kind_name_unique` ON `categories` (`user_id`,`kind`,`name`);--> statement-breakpoint
CREATE INDEX `transactions_user_id_category_id_kind` ON `transactions` (`user_id`,`category_id`,`kind`);--> statement-breakpoint
CREATE INDEX `transactions_user_occurred_at` ON `transactions` (`user_id`,`occurred_at`);
