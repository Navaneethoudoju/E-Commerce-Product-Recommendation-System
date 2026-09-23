import fs from "fs";
import path from "path";

export default class MockDatabase {
  constructor(dbPath) {
    this.dbPath = dbPath;
    this.jsonPath = dbPath.replace(/\.sqlite$/, ".json");
    this.data = {
      events: [],
      new_products: []
    };
    this.load();
  }

  load() {
    try {
      if (fs.existsSync(this.jsonPath)) {
        const fileContent = fs.readFileSync(this.jsonPath, "utf-8");
        this.data = JSON.parse(fileContent);
        if (!this.data.events) this.data.events = [];
        if (!this.data.new_products) this.data.new_products = [];
      }
    } catch (e) {
      console.warn("Failed to load mock database, starting fresh:", e);
    }
  }

  save() {
    try {
      const dir = path.dirname(this.jsonPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(this.jsonPath, JSON.stringify(this.data, null, 2), "utf-8");
    } catch (e) {
      console.error("Failed to save mock database:", e);
    }
  }

  exec(sql) {
    // No-op for CREATE TABLE/INDEX statements
  }

  prepare(sql) {
    const self = this;
    const cleanSql = sql.trim().replace(/\s+/g, " ");

    if (cleanSql.startsWith("INSERT INTO events")) {
      return {
        run(customerId, productId, eventType, ts) {
          self.data.events.push({
            customer_id: customerId,
            product_id: productId,
            event_type: eventType,
            ts: ts
          });
          self.save();
          return { changes: 1 };
        }
      };
    }

    if (cleanSql.startsWith("SELECT product_id, event_type, ts FROM events WHERE customer_id = ?")) {
      return {
        all(customerId, limit) {
          return self.data.events
            .filter(e => e.customer_id === customerId)
            .sort((a, b) => b.ts - a.ts)
            .slice(0, limit)
            .map(e => ({
              product_id: e.product_id,
              event_type: e.event_type,
              ts: e.ts
            }));
        }
      };
    }

    if (cleanSql.startsWith("SELECT COUNT(*) as n FROM events WHERE customer_id = ?")) {
      return {
        get(customerId) {
          const count = self.data.events.filter(e => e.customer_id === customerId).length;
          return { n: count };
        }
      };
    }

    if (cleanSql.startsWith("INSERT OR REPLACE INTO new_products")) {
      return {
        run(product) {
          self.data.new_products = self.data.new_products.filter(p => p.product_id !== product.product_id);
          self.data.new_products.push({
            product_id: product.product_id,
            category: product.category,
            product_name: product.product_name,
            price: product.price,
            content_text: product.content_text,
            created_at: product.created_at
          });
          self.save();
          return { changes: 1 };
        }
      };
    }

    if (cleanSql.startsWith("SELECT * FROM new_products ORDER BY created_at DESC")) {
      return {
        all() {
          return [...self.data.new_products].sort((a, b) => b.created_at - a.created_at);
        }
      };
    }

    throw new Error(`MockDatabase: Unsupported query: ${cleanSql}`);
  }
}
