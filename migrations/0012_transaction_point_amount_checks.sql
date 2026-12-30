PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_transactions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`occurred_at` integer NOT NULL,
	`kind` text NOT NULL,
	`amount` integer NOT NULL,
	`point_amount` integer DEFAULT 0 NOT NULL,
	`category_id` integer,
	`wallet_id` integer,
	`memo` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`,`category_id`,`kind`) REFERENCES `categories`(`user_id`,`id`,`kind`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`,`wallet_id`) REFERENCES `wallets`(`user_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "transactions_kind_check" CHECK("__new_transactions"."kind" IN ('expense', 'income')),
	CONSTRAINT "transactions_amount_check" CHECK("__new_transactions"."amount" >= 0),
	CONSTRAINT "transactions_point_amount_check" CHECK("__new_transactions"."point_amount" >= 0 AND "__new_transactions"."point_amount" <= "__new_transactions"."amount"),
	CONSTRAINT "transactions_income_point_amount_check" CHECK("__new_transactions"."kind" = 'expense' OR "__new_transactions"."point_amount" = 0)
);
--> statement-breakpoint
INSERT INTO `__new_transactions`("id", "user_id", "occurred_at", "kind", "amount", "point_amount", "category_id", "wallet_id", "memo", "created_at", "updated_at") SELECT "id", "user_id", "occurred_at", "kind", "amount", "point_amount", "category_id", "wallet_id", "memo", "created_at", "updated_at" FROM `transactions`;--> statement-breakpoint
DROP TABLE `transactions`;--> statement-breakpoint
ALTER TABLE `__new_transactions` RENAME TO `transactions`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `transactions_user_id_category_id_kind` ON `transactions` (`user_id`,`category_id`,`kind`);--> statement-breakpoint
CREATE INDEX `transactions_user_id_wallet_id` ON `transactions` (`user_id`,`wallet_id`);--> statement-breakpoint
CREATE INDEX `transactions_user_occurred_at` ON `transactions` (`user_id`,`occurred_at`);