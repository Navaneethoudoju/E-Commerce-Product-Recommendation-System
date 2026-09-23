export const CATEGORY_COLORS = {
  electronics: "#1F3A2E",
  home_kitchen: "#9A3324",
  fashion_apparel: "#4A3B22",
  beauty_health: "#6B3F69",
  books_media: "#2C4F3E",
  toys_baby: "#B9791E",
  sports_outdoors: "#25506B",
};

export function swatchColor(category) {
  return CATEGORY_COLORS[category] || "#3A342A";
}

export function initials(name) {
  return name
    .split(" ")
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
}

export function labelCategory(category) {
  return category.replace(/_/g, " ");
}

// demo "shoppers" the header switcher can pick between — mirrors the trained customer_ids
// plus a guaranteed brand-new visitor to demo cold start
export const DEMO_SHOPPERS = [
  { id: "C00001", label: "C00001 — returning shopper" },
  { id: "C00042", label: "C00042 — returning shopper" },
  { id: "C01000", label: "C01000 — returning shopper" },
  { id: `NEW-${Math.random().toString(36).slice(2, 8)}`, label: "New visitor (cold start)" },
];
