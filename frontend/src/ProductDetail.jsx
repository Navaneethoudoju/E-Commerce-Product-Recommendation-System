import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { api } from "./api.js";
import { useShop } from "./ShopContext.jsx";
import ProductCard from "./ProductCard.jsx";
import { swatchColor, initials, labelCategory } from "./ui.js";

export default function ProductDetail() {
  const { id } = useParams();
  const { logEvent } = useShop();
  const [product, setProduct] = useState(null);
  const [similar, setSimilar] = useState([]);

  useEffect(() => {
    api.product(id).then(setProduct).catch(console.error);
    api.similar(id, 8).then((r) => setSimilar(r.items)).catch(console.error);
  }, [id]);

  useEffect(() => {
    if (product) logEvent(product.product_id, "view");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product?.product_id]);

  if (!product) return <div className="empty-state">Loading…</div>;

  return (
    <div className="section">
      <div className="detail-grid">
        <div className="big-swatch" style={{ background: swatchColor(product.category) }}>
          {initials(product.product_name)}
        </div>
        <div>
          <div className="tag-strip">
            <span className="rec-ticket">✂ {labelCategory(product.category)}</span>
            <span className="rec-ticket new">✂ {product.product_id}</span>
          </div>
          <h1 className="detail-title">{product.product_name}</h1>
          <div className="detail-price">${product.price?.toFixed(2)}</div>
          <div className="card-actions" style={{ maxWidth: 320 }}>
            <button className="btn" onClick={() => logEvent(product.product_id, "cart")}>
              Add to cart
            </button>
            <button className="btn buy" onClick={() => logEvent(product.product_id, "purchase")}>
              Buy now
            </button>
          </div>
        </div>
      </div>

      <div className="section-head" style={{ marginTop: 48 }}>
        <h2>Similar items</h2>
        <span className="section-tag">content-based · TF-IDF cosine similarity</span>
      </div>
      <div className="grid">
        {similar.map((p) => (
          <ProductCard key={p.product_id} product={p} onEvent={logEvent} />
        ))}
      </div>
    </div>
  );
}
