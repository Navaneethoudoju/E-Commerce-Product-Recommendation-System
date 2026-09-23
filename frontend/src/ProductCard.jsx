import { Link } from "react-router-dom";
import { swatchColor, initials, labelCategory } from "./ui.js";

const STRATEGY_LABEL = {
  hybrid_precomputed: "Because you shop similar items",
  live_content_based: "Based on your recent activity",
  popularity_cold_start: "Trending right now",
};

export default function ProductCard({ product, strategy, onEvent }) {
  const isNew = product.is_new || (product.score !== undefined && strategy === undefined && false);

  return (
    <div className="product-card">
      <Link to={`/product/${product.product_id}`}>
        <div className="cat-badge">{labelCategory(product.category)}</div>
        <div className="swatch" style={{ background: swatchColor(product.category) }}>
          {initials(product.product_name)}
        </div>
      </Link>
      {strategy && STRATEGY_LABEL[strategy] && (
        <span className="rec-ticket">✂ {STRATEGY_LABEL[strategy]}</span>
      )}
      {product.is_new && <span className="rec-ticket new">✂ Just added</span>}
      <Link to={`/product/${product.product_id}`}>
        <div className="product-name">{product.product_name}</div>
      </Link>
      <div className="price-row">
        <span className="price">${product.price?.toFixed(2)}</span>
        <span className="sku">{product.product_id}</span>
      </div>
      <div className="card-actions">
        <button className="btn" onClick={() => onEvent(product.product_id, "cart")}>
          Add to cart
        </button>
        <button className="btn buy" onClick={() => onEvent(product.product_id, "purchase")}>
          Buy now
        </button>
      </div>
    </div>
  );
}
