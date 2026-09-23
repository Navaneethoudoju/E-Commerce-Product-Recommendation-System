import {
  productById,
  productIds,
  itemSimilarity,
  userRecommendations,
  popularity,
} from "./data.js";
import { getRecentEvents, isKnownActiveUser, getNewProducts } from "./events.js";

const RECENCY_HALF_LIFE_MS = 1000 * 60 * 60 * 6; // recent events matter a lot for ~6h

function recencyWeight(ts) {
  const ageMs = Date.now() - ts;
  return Math.pow(0.5, ageMs / RECENCY_HALF_LIFE_MS);
}

const EVENT_STRENGTH = { view: 1, cart: 3, purchase: 5 };

/**
 * Re-rank a base candidate list using the user's *live* recent events (clicks/cart/purchase
 * since the model was last trained). This is what makes recommendations feel "real-time"
 * without retraining anything: we boost candidates similar to what they just interacted with.
 */
function reRankWithRecentEvents(candidates, customerId, boostWeight = 0.35) {
  const recent = getRecentEvents(customerId, 15);
  if (recent.length === 0) return candidates;

  const boost = new Map();
  for (const ev of recent) {
    const sims = itemSimilarity[ev.product_id] || [];
    const strength = (EVENT_STRENGTH[ev.event_type] || 1) * recencyWeight(ev.ts);
    for (const { product_id, score } of sims) {
      boost.set(product_id, (boost.get(product_id) || 0) + score * strength);
    }
  }
  if (boost.size === 0) return candidates;

  const maxBoost = Math.max(...boost.values());
  const merged = candidates.map((c) => ({
    ...c,
    score: c.score + boostWeight * ((boost.get(c.product_id) || 0) / maxBoost),
  }));

  // also splice in strong live-boosted items that weren't in the original candidate set
  const existingIds = new Set(candidates.map((c) => c.product_id));
  const extra = [...boost.entries()]
    .filter(([pid]) => !existingIds.has(pid) && productIds.has(pid))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([pid, b]) => ({ product_id: pid, score: boostWeight * (b / maxBoost) }));

  return [...merged, ...extra].sort((a, b) => b.score - a.score);
}

/** Simple keyword-overlap content score for products added at runtime (no TF-IDF vector yet). */
function scoreNewProductAgainst(newProduct, recentProductIds) {
  const words = new Set(newProduct.content_text.split(/\s+/));
  let score = 0;
  for (const pid of recentProductIds) {
    const p = productById.get(pid);
    if (!p) continue;
    const pWords = new Set(`${p.category} ${p.product_name}`.toLowerCase().split(/\s+/));
    const overlap = [...words].filter((w) => pWords.has(w)).length;
    if (p.category === newProduct.category) score += 1; // category match is the strongest signal
    score += overlap * 0.2;
  }
  return score;
}

export function getRecommendationsForUser(customerId, { n = 12, category = null } = {}) {
  let base;
  let strategy;

  if (userRecommendations[customerId]) {
    base = userRecommendations[customerId].slice(0, n * 2);
    strategy = "hybrid_precomputed";
  } else if (isKnownActiveUser(customerId)) {
    // known via live events only (signed up after training run) -> build recs purely from
    // content similarity of what they've clicked/bought so far
    const recent = getRecentEvents(customerId, 10);
    const scoreMap = new Map();
    for (const ev of recent) {
      const strength = (EVENT_STRENGTH[ev.event_type] || 1) * recencyWeight(ev.ts);
      for (const { product_id, score } of itemSimilarity[ev.product_id] || []) {
        scoreMap.set(product_id, (scoreMap.get(product_id) || 0) + score * strength);
      }
    }
    base = [...scoreMap.entries()]
      .map(([product_id, score]) => ({ product_id, score }))
      .sort((a, b) => b.score - a.score)
      .slice(0, n * 2);
    strategy = "live_content_based";
  } else {
    // true cold-start: brand-new user, zero signal
    const pool = category && popularity.by_category[category]
      ? popularity.by_category[category]
      : popularity.overall;
    base = pool.slice(0, n * 2).map((product_id, i) => ({ product_id, score: 1 - i / (n * 2) }));
    strategy = "popularity_cold_start";
  }

  const reRanked = reRankWithRecentEvents(base, customerId);

  // splice in any recently-added products (registered at runtime) that match the user's taste
  const recentProductIds = getRecentEvents(customerId, 10).map((e) => e.product_id);
  const newProducts = getNewProducts();
  const newProductScored = newProducts
    .map((np) => ({
      product_id: np.product_id,
      score: scoreNewProductAgainst(np, recentProductIds) * 0.5,
      is_new: true,
    }))
    .filter((x) => x.score > 0);

  const combined = [...reRanked, ...newProductScored]
    .sort((a, b) => b.score - a.score)
    .slice(0, n);

  return {
    strategy,
    recommendations: combined
      .map((c) => ({ ...productById.get(c.product_id), score: c.score }))
      .filter(Boolean),
  };
}

export function getSimilarProducts(productId, n = 8) {
  const sims = itemSimilarity[productId] || [];
  return sims
    .slice(0, n)
    .map((s) => ({ ...productById.get(s.product_id), score: s.score }))
    .filter(Boolean);
}

export function getPopular(n = 12, category = null) {
  const pool = category && popularity.by_category[category] ? popularity.by_category[category] : popularity.overall;
  return pool.slice(0, n).map((pid) => productById.get(pid)).filter(Boolean);
}
