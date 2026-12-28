CREATE TABLE `wallets` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`name` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `wallets_user_id_id_unique` ON `wallets` (`user_id`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `wallets_user_id_name_unique` ON `wallets` (`user_id`,`name`);