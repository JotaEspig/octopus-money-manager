CREATE TABLE `market_splits` (
	`series_key` text NOT NULL,
	`date` text NOT NULL,
	`numerator` real NOT NULL,
	`denominator` real NOT NULL,
	PRIMARY KEY(`series_key`, `date`),
	FOREIGN KEY (`series_key`) REFERENCES `market_series`(`key`) ON UPDATE no action ON DELETE cascade
);
