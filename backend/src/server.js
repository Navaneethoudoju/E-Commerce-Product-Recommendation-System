import express from "express";
import cors from "cors";
import morgan from "morgan";
import { products, productById, categories, evalMetrics } from "./data.js";
import { getRecommendationsForUser, getSimilarProducts, getPopular } from "./recommend.js";
import { logEvent, registerNewProduct } from "./events.js";

const app = express();
const PORT = process.env.PORT || 4000;

app.use(cors());
app.use(express.json());
app.use(morgan("tiny"));

// ---- health ----
app.get("/api/health", (_req, res) => res.json({ ok: true }));

// ---- catalog ----
app.get("/api/products", (req, res) => {
  const { category, q, page = 1, pageSize = 24 } = req.query;
  let list = products;
  if (category) list = list.filter((p) => p.category === category);
  if (q) {
    const needle = String(q).toLowerCase();
    list = list.filter((p) => p.product_name.toLowerCase().includes(needle));
  }
  const start = (Number(page) - 1) * Number(pageSize);
  res.json({
    total: list.length,
    page: Number(page),
    pageSize: Number(pageSize),
    items: list.slice(start, start + Number(pageSize)),
  });
});

app.get("/api/categories", (_req, res) => res.json({ categories }));

app.get("/api/products/:id", (req, res) => {
  const product = productById.get(req.params.id);
  if (!product) return res.status(404).json({ error: "not_found" });
  res.json(product);
});

app.get("/api/products/:id/similar", (req, res) => {
  const n = Number(req.query.n) || 8;
  res.json({ items: getSimilarProducts(req.params.id, n) });
});

// ---- new product ingestion (simulates "newly added product" cold start) ----
app.post("/api/products", (req, res) => {
  const { product_id, category, product_name, price } = req.body || {};
  if (!product_id || !category || !product_name || price == null) {
    return res.status(400).json({ error: "product_id, category, product_name, price are required" });
  }
  const product = { product_id, category, product_name, price, created_at: new Date().toISOString() };
  registerNewProduct(product);
  productById.set(product_id, product); // make immediately visible to /api/products/:id
  products.push(product);
  res.status(201).json(product);
});

// ---- recommendations ----
app.get("/api/recommendations/:customerId", (req, res) => {
  const n = Number(req.query.n) || 12;
  const category = req.query.category || null;
  const result = getRecommendationsForUser(req.params.customerId, { n, category });
  res.json(result);
});

app.get("/api/popular", (req, res) => {
  const n = Number(req.query.n) || 12;
  const category = req.query.category || null;
  res.json({ items: getPopular(n, category) });
});

// ---- real-time event ingestion (view/cart/purchase) ----
app.post("/api/events", (req, res) => {
  const { customer_id, product_id, event_type } = req.body || {};
  if (!customer_id || !product_id || !["view", "cart", "purchase"].includes(event_type)) {
    return res.status(400).json({ error: "customer_id, product_id, event_type(view|cart|purchase) required" });
  }
  if (!productById.has(product_id)) {
    return res.status(404).json({ error: "unknown product_id" });
  }
  logEvent(customer_id, product_id, event_type);
  res.status(201).json({ ok: true });
});

// ---- model evaluation report (for the frontend "How it works" panel) ----
app.get("/api/eval-metrics", (_req, res) => res.json(evalMetrics));

app.listen(PORT, () => {
  console.log(`Recommender API listening on http://localhost:${PORT}`);
});
