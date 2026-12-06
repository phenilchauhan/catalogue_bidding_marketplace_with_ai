-- =====================================================================
-- Catalogue + Bidding Marketplace — schema
-- MySQL 8.0+ (tested on 8.4). All money is stored in minor units (paise).
-- All timestamps are UTC (`DATETIME(3)`), compared with UTC_TIMESTAMP(3).
-- =====================================================================

CREATE TABLE IF NOT EXISTS users (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name          VARCHAR(80)  NOT NULL,
  email         VARCHAR(190) NOT NULL,
  password_hash VARCHAR(100) NOT NULL,
  role          ENUM('buyer','admin') NOT NULL DEFAULT 'buyer',
  -- Customer contact details used for delivery. Email is immutable.
  phone         VARCHAR(20)  NULL,
  address       VARCHAR(500) NULL,
  created_at    DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS categories (
  id   INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(80) NOT NULL,
  slug VARCHAR(80) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_categories_slug (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS products (
  id                  INT UNSIGNED NOT NULL AUTO_INCREMENT,
  seller_id           INT UNSIGNED NOT NULL,
  category_id         INT UNSIGNED NOT NULL,
  title               VARCHAR(160) NOT NULL,
  description         TEXT NOT NULL,
  specs               JSON NULL,
  tags                JSON NULL,
  image_url           VARCHAR(500) NULL,
  listing_type        ENUM('fixed','auction') NOT NULL,

  -- fixed listing price, or the buy-now price of an auction listing
  price_cents         INT UNSIGNED NULL,
  -- auction fields
  starting_price_cents INT UNSIGNED NULL,
  reserve_price_cents  INT UNSIGNED NULL,
  min_increment_cents  INT UNSIGNED NULL,
  current_bid_cents    INT UNSIGNED NULL,
  current_bidder_id    INT UNSIGNED NULL,
  bid_count            INT UNSIGNED NOT NULL DEFAULT 0,
  starts_at            DATETIME(3) NULL,
  ends_at              DATETIME(3) NULL,
  original_ends_at     DATETIME(3) NULL,
  extension_count      INT UNSIGNED NOT NULL DEFAULT 0,
  winner_id            INT UNSIGNED NULL,

  status              ENUM('active','sold','ended','cancelled') NOT NULL DEFAULT 'active',
  stock               INT UNSIGNED NOT NULL DEFAULT 1,
  created_at          DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at          DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),

  PRIMARY KEY (id),
  KEY idx_products_status_ends (status, ends_at),
  KEY idx_products_category (category_id),
  KEY idx_products_type (listing_type),
  KEY idx_products_created (created_at),
  CONSTRAINT fk_products_seller   FOREIGN KEY (seller_id)   REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT fk_products_category FOREIGN KEY (category_id) REFERENCES categories (id) ON DELETE RESTRICT,
  CONSTRAINT fk_products_winner   FOREIGN KEY (winner_id)   REFERENCES users (id) ON DELETE SET NULL,
  -- An auction must be fully configured; a fixed listing must have a price.
  CONSTRAINT chk_products_listing CHECK (
    (listing_type = 'fixed' AND price_cents IS NOT NULL AND price_cents > 0)
    OR
    (listing_type = 'auction'
      AND starting_price_cents IS NOT NULL AND starting_price_cents > 0
      AND min_increment_cents IS NOT NULL AND min_increment_cents > 0
      AND ends_at IS NOT NULL AND starts_at IS NOT NULL
      AND ends_at > starts_at)
  ),
  CONSTRAINT chk_products_buynow CHECK (
    price_cents IS NULL OR starting_price_cents IS NULL OR price_cents >= starting_price_cents
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Bid history. The UNIQUE (product_id, amount_cents) index is the database-level
-- guarantee that two identical winning amounts can never both be stored, even if
-- application code were wrong. The "must beat the highest bid" rule makes
-- repeated amounts impossible by definition.
CREATE TABLE IF NOT EXISTS bids (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  product_id   INT UNSIGNED NOT NULL,
  user_id      INT UNSIGNED NOT NULL,
  amount_cents INT UNSIGNED NOT NULL,
  created_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_bids_product_amount (product_id, amount_cents),
  KEY idx_bids_product_time (product_id, created_at),
  KEY idx_bids_user (user_id),
  CONSTRAINT fk_bids_product FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE CASCADE,
  CONSTRAINT fk_bids_user    FOREIGN KEY (user_id)    REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT chk_bids_positive CHECK (amount_cents > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Permanent record of every auction win. Rows are never deleted when the
-- product is re-activated, re-listed or won again, so a customer's win history
-- (and the admin's all-wins view) keeps every past winner.
CREATE TABLE IF NOT EXISTS auction_wins (
  id           INT UNSIGNED NOT NULL AUTO_INCREMENT,
  product_id   INT UNSIGNED NOT NULL,
  user_id      INT UNSIGNED NOT NULL,
  amount_cents INT UNSIGNED NOT NULL,
  won_at       DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_auction_wins_product_user (product_id, user_id),
  KEY idx_auction_wins_user (user_id, won_at),
  KEY idx_auction_wins_product (product_id),
  CONSTRAINT fk_auction_wins_product FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE CASCADE,
  CONSTRAINT fk_auction_wins_user    FOREIGN KEY (user_id)    REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS cart_items (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id    INT UNSIGNED NOT NULL,
  product_id INT UNSIGNED NOT NULL,
  qty        INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_cart_user_product (user_id, product_id),
  CONSTRAINT fk_cart_user    FOREIGN KEY (user_id)    REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_cart_product FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE CASCADE,
  CONSTRAINT chk_cart_qty CHECK (qty > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS orders (
  id              INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id         INT UNSIGNED NOT NULL,
  status          ENUM('pending_payment','paid','cancelled') NOT NULL DEFAULT 'pending_payment',
  total_cents     INT UNSIGNED NOT NULL,
  payment_ref     VARCHAR(64) NULL,
  payment_method  ENUM('cash','card','upi') NULL,
  -- Set when the order was created by paying for a won auction. The UNIQUE key
  -- makes "pay for the same win twice" impossible at the database level.
  win_product_id  INT UNSIGNED NULL,
  -- Delivery details captured when the order was placed (snapshot, so later
  -- profile edits do not rewrite an existing order).
  ship_name       VARCHAR(80)  NULL,
  ship_phone      VARCHAR(20)  NULL,
  ship_address    VARCHAR(500) NULL,
  created_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  paid_at         DATETIME(3) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_orders_win_product (win_product_id),
  KEY idx_orders_user (user_id, created_at),
  CONSTRAINT fk_orders_user    FOREIGN KEY (user_id)    REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_orders_product FOREIGN KEY (win_product_id) REFERENCES products (id) ON DELETE SET NULL,
  CONSTRAINT chk_orders_total CHECK (total_cents >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS order_items (
  id               INT UNSIGNED NOT NULL AUTO_INCREMENT,
  order_id         INT UNSIGNED NOT NULL,
  product_id       INT UNSIGNED NOT NULL,
  title_snapshot   VARCHAR(160) NOT NULL,
  unit_price_cents INT UNSIGNED NOT NULL,
  qty              INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  KEY idx_order_items_order (order_id),
  CONSTRAINT fk_order_items_order   FOREIGN KEY (order_id)   REFERENCES orders (id) ON DELETE CASCADE,
  CONSTRAINT fk_order_items_product FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE RESTRICT,
  CONSTRAINT chk_order_items_qty CHECK (qty > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Cached embeddings for semantic search / similar items. Rebuilt lazily when a
-- listing changes; the app never depends on this table being populated.
CREATE TABLE IF NOT EXISTS product_embeddings (
  product_id INT UNSIGNED NOT NULL,
  model      VARCHAR(80) NOT NULL,
  dim        SMALLINT UNSIGNED NOT NULL,
  vector     JSON NOT NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (product_id, model),
  CONSTRAINT fk_embeddings_product FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
