import { useEffect, useState } from "react";
import { Routes, Route, Link } from "react-router-dom";
import { api } from "./api.js";
import { useShop } from "./ShopContext.jsx";
import { DEMO_SHOPPERS, labelCategory } from "./ui.js";
import Home from "./Home.jsx";
import ProductDetail from "./ProductDetail.jsx";

export default function App() {
  const { shopperId, setShopperId, cartCount, toasts } = useShop();
  const [categories, setCategories] = useState([]);
  const [category, setCategory] = useState(null);
  const [search, setSearch] = useState("");

  useEffect(() => {
    api.categories().then((r) => setCategories(r.categories)).catch(console.error);
  }, []);

  useEffect(() => {
    if (!shopperId) setShopperId(DEMO_SHOPPERS[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <header className="site-header">
        <div className="container site-header-inner">
          <Link to="/" className="wordmark">
            Shelf&amp;Signal <small>rec engine demo</small>
          </Link>
          <div className="search-box">
            <input
              placeholder="Search the catalog…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="shopper-switcher">
            <span>Shopping as</span>
            <select value={shopperId || ""} onChange={(e) => setShopperId(e.target.value)}>
              {DEMO_SHOPPERS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
          <div className="cart-pill">🛒 {cartCount}</div>
        </div>
        <div className="container category-nav">
          <button
            className={`category-chip ${!category ? "active" : ""}`}
            onClick={() => setCategory(null)}
          >
            All
          </button>
          {categories.map((c) => (
            <button
              key={c}
              className={`category-chip ${category === c ? "active" : ""}`}
              onClick={() => setCategory(c)}
            >
              {labelCategory(c)}
            </button>
          ))}
        </div>
      </header>

      <main className="container">
        <Routes>
          <Route path="/" element={<Home search={search} category={category} />} />
          <Route path="/product/:id" element={<ProductDetail />} />
        </Routes>
      </main>

      <footer className="footer">
        <div className="container">
          Hybrid recommender demo · collaborative filtering (ALS) + content-based (TF-IDF) ·
          served from precomputed artifacts, re-ranked live from your clicks.
        </div>
      </footer>

      {toasts.map((t) => (
        <div key={t.id} className="event-toast">
          {t.msg}
        </div>
      ))}
    </>
  );
}
