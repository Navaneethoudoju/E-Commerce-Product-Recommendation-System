import { useEffect, useState } from "react";
import { api } from "./api.js";
import { useShop } from "./ShopContext.jsx";
import ProductCard from "./ProductCard.jsx";
import { labelCategory } from "./ui.js";

export default function Home({ search, category }) {
  const { shopperId, logEvent } = useShop();
  const [recs, setRecs] = useState(null);
  const [popular, setPopular] = useState([]);
  const [catalog, setCatalog] = useState({ items: [], total: 0 });
  const [showMetrics, setShowMetrics] = useState(false);
  const [metrics, setMetrics] = useState(null);

  useEffect(() => {
    if (!shopperId) return;
    api.recommendations(shopperId, { n: 8 }).then(setRecs).catch(console.error);
  }, [shopperId]);

  useEffect(() => {
    api.popular({ n: 8 }).then(setPopular).catch(console.error);
  }, []);

  useEffect(() => {
    api
      .products({ q: search || "", category: category || "", pageSize: 24 })
      .then(setCatalog)
      .catch(console.error);
  }, [search, category]);

  useEffect(() => {
    if (showMetrics && !metrics) api.evalMetrics().then(setMetrics);
  }, [showMetrics, metrics]);

  return (
    <>
      <section className="section" style={{ paddingTop: 28 }}>
        <div className="section-head">
          <h2>Recommended for you</h2>
          <span className="strategy-note">
            {recs ? `strategy: ${recs.strategy}` : "loading…"}
          </span>
        </div>
        {recs?.recommendations?.length ? (
          <div className="grid">
            {recs.recommendations.map((p) => (
              <ProductCard key={p.product_id} product={p} strategy={recs.strategy} onEvent={logEvent} />
            ))}
          </div>
        ) : (
          <div className="empty-state">Pick a shopper above to see personalized picks.</div>
        )}
      </section>

      <section className="section" style={{ paddingTop: 0 }}>
        <div className="section-head">
          <h2>Trending now</h2>
          <span className="section-tag">popularity baseline</span>
        </div>
        <div className="grid">
          {popular?.items?.map((p) => (
            <ProductCard key={p.product_id} product={p} onEvent={logEvent} />
          ))}
        </div>
      </section>

      <section className="section" style={{ paddingTop: 0 }}>
        <div className="section-head">
          <h2>{category ? labelCategory(category) : "Full catalog"}</h2>
          <span className="section-tag">{catalog.total} items</span>
        </div>
        <div className="grid">
          {catalog.items.map((p) => (
            <ProductCard key={p.product_id} product={p} onEvent={logEvent} />
          ))}
        </div>
      </section>

      <section className="section">
        <button className="btn" onClick={() => setShowMetrics((s) => !s)}>
          {showMetrics ? "Hide" : "Show"} model evaluation (Precision@K / Recall@K / MAP / NDCG)
        </button>
        {showMetrics && metrics && (
          <div className="metrics-panel" style={{ marginTop: 16 }}>
            <table className="metrics-table">
              <thead>
                <tr>
                  <th>Strategy</th>
                  <th>Precision@10</th>
                  <th>Recall@10</th>
                  <th>MAP@10</th>
                  <th>NDCG@10</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(metrics).map(([name, m]) => (
                  <tr key={name}>
                    <td>{name}</td>
                    <td>{m["Precision@10"]?.toFixed(4)}</td>
                    <td>{m["Recall@10"]?.toFixed(4)}</td>
                    <td>{m["MAP@10"]?.toFixed(4)}</td>
                    <td>{m["NDCG@10"]?.toFixed(4)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
