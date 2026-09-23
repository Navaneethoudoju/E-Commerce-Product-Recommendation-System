import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "..", "data");

function loadJSON(name, fallback) {
  const p = path.join(DATA_DIR, name);
  if (!fs.existsSync(p)) {
    console.warn(`[data] missing ${name}, using fallback. Run the notebook in /ml first.`);
    return fallback;
  }
  return JSON.parse(fs.readFileSync(p, "utf-8"));
}

export const products = loadJSON("products.json", []);
export const itemSimilarity = loadJSON("item_similarity.json", {});
export const userRecommendations = loadJSON("user_recommendations.json", {});
export const popularity = loadJSON("popularity.json", { overall: [], by_category: {} });
export const evalMetrics = loadJSON("eval_metrics.json", {});

export const productById = new Map(products.map((p) => [p.product_id, p]));
export const productIds = new Set(products.map((p) => p.product_id));
export const categories = [...new Set(products.map((p) => p.category))];

console.log(
  `[data] loaded ${products.length} products, ${Object.keys(userRecommendations).length} users with precomputed recs`
);
