import Database from "./mock-db.js";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const db = new Database(path.join(__dirname, "..", "data", "events.sqlite"));

db.exec(`
  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id TEXT NOT NULL,
    product_id TEXT NOT NULL,
    event_type TEXT NOT NULL CHECK (event_type IN ('view','cart','purchase')),
    ts INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_events_customer ON events(customer_id, ts DESC);

  CREATE TABLE IF NOT EXISTS new_products (
    product_id TEXT PRIMARY KEY,
    category TEXT NOT NULL,
    product_name TEXT NOT NULL,
    price REAL NOT NULL,
    content_text TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
`);

const insertEvent = db.prepare(
  "INSERT INTO events (customer_id, product_id, event_type, ts) VALUES (?, ?, ?, ?)"
);
const recentForCustomer = db.prepare(
  "SELECT product_id, event_type, ts FROM events WHERE customer_id = ? ORDER BY ts DESC LIMIT ?"
);
const eventCountForCustomer = db.prepare(
  "SELECT COUNT(*) as n FROM events WHERE customer_id = ?"
);
const insertNewProduct = db.prepare(
  `INSERT OR REPLACE INTO new_products (product_id, category, product_name, price, content_text, created_at)
   VALUES (@product_id, @category, @product_name, @price, @content_text, @created_at)`
);
const allNewProducts = db.prepare("SELECT * FROM new_products ORDER BY created_at DESC");

export function logEvent(customerId, productId, eventType) {
  insertEvent.run(customerId, productId, eventType, Date.now());
}

export function getRecentEvents(customerId, limit = 10) {
  return recentForCustomer.all(customerId, limit);
}

export function isKnownActiveUser(customerId, minEvents = 1) {
  return eventCountForCustomer.get(customerId).n >= minEvents;
}

// Cold-start for NEW PRODUCTS added after the model was trained: store them here so the
// content-based similarity endpoint can score them on the fly against the TF-IDF-less
// keyword overlap fallback (see recommend.js: scoreNewProductAgainst).
export function registerNewProduct(product) {
  insertNewProduct.run({
    product_id: product.product_id,
    category: product.category,
    product_name: product.product_name,
    price: product.price,
    content_text: `${product.category} ${product.product_name}`.toLowerCase(),
    created_at: Date.now(),
  });
}

export function getNewProducts() {
  return allNewProducts.all();
}

export default db;
