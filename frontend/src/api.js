const BASE = import.meta.env.VITE_API_URL || "http://localhost:4000";

async function req(path, opts) {
  const res = await fetch(`${BASE}${path}`, {
    headers: { "Content-Type": "application/json" },
    ...opts,
  });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  return res.json();
}

export const api = {
  products: (params = {}) =>
    req(`/api/products?${new URLSearchParams(params)}`),
  product: (id) => req(`/api/products/${id}`),
  similar: (id, n = 8) => req(`/api/products/${id}/similar?n=${n}`),
  categories: () => req(`/api/categories`),
  recommendations: (customerId, params = {}) =>
    req(`/api/recommendations/${customerId}?${new URLSearchParams(params)}`),
  popular: (params = {}) => req(`/api/popular?${new URLSearchParams(params)}`),
  logEvent: (customer_id, product_id, event_type) =>
    req(`/api/events`, {
      method: "POST",
      body: JSON.stringify({ customer_id, product_id, event_type }),
    }),
  createProduct: (product) =>
    req(`/api/products`, { method: "POST", body: JSON.stringify(product) }),
  evalMetrics: () => req(`/api/eval-metrics`),
};
