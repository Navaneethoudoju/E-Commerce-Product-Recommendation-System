# Shelf & Signal — Hybrid E-Commerce Recommender

A complete hybrid product recommender: collaborative filtering + content-based filtering,
cold-start handling, offline evaluation (Precision@K / Recall@K / MAP@K / NDCG@K), a
Node.js/Express API, a React (Vite) storefront, real-time re-ranking from live clicks, and
deployment configs.

```
ecommerce-recsys/
├── ml/                     Python: data, training notebook, artifact export
│   ├── generate_data.py    synthetic Olist-schema dataset generator
│   ├── pipeline.py         source-of-truth script (jupytext light format)
│   ├── hybrid_recommender.ipynb   the executed notebook (open this)
│   └── data/                generated CSVs
├── backend/                Node.js/Express API
│   ├── src/server.js        routes
│   ├── src/recommend.js     hybrid lookup + live re-ranking + cold start
│   ├── src/events.js        SQLite event log (views/cart/purchases)
│   ├── src/data.js          loads precomputed artifacts
│   └── data/                 artifacts exported by the notebook (JSON) + events.sqlite
├── frontend/                React + Vite storefront
├── docker-compose.yml        local full-stack run
├── deploy/render.yaml         Render blueprint
└── frontend/vercel.json       Vercel rewrite config
```

## Why this architecture

Model **training** happens offline in Python (`ml/`). The **API never runs Python or
retrains at request time** — it loads precomputed JSON artifacts once at boot and serves
from memory, which is why Node.js is a perfectly good fit for the backend even though the
model itself is trained in scikit-learn/`implicit`. "Real-time" personalization is handled
cheaply: every click/cart/purchase is logged to SQLite and used to **re-rank** the
precomputed candidate list against a content-similarity boost — no retraining needed for
that to feel live.

## 1. Dataset

This ships with a **synthetic dataset** (`ml/generate_data.py`) built to the exact schema of
[Kaggle's Olist Brazilian E-Commerce dataset](https://www.kaggle.com/datasets/olistbr/brazilian-ecommerce),
because this environment has no network access to Kaggle. It has 4,000 customers, ~600
products across 7 categories, and 60,000 view/cart/purchase events with realistic per-user
category affinity — enough to demonstrate every feature (CF, content-based, cold start,
metrics) meaningfully.

### Using the real Olist dataset

1. Download `olist_products_dataset.csv`, `olist_customers_dataset.csv`,
   `olist_order_items_dataset.csv`, `olist_orders_dataset.csv`, `olist_order_reviews_dataset.csv`,
   `product_category_name_translation.csv` from Kaggle.
2. Replace the loading cell in `ml/hybrid_recommender.ipynb` (Section 1) with a join that
   produces the same four columns this pipeline expects:
   - `products`: `product_id, category, product_name, price, created_at`
   - `customers`: `customer_id, signup_date`
   - `order_items`: `order_id, customer_id, product_id, event_type, order_date, price`
     (Olist only has purchases — set `event_type="purchase"` for all rows, or optionally
     synthesize `view`/`cart` weighting if you also have clickstream data)
   - `reviews`: `order_id, product_id, review_score`
3. Re-run the notebook top to bottom. Everything downstream (TF-IDF, ALS, hybrid scorer,
   metrics, artifact export) works unchanged because it only depends on that schema.

Other datasets that fit this pipeline with the same minimal adapter: **H&M Personalized
Fashion Recommendations** (rich product metadata + images, larger), or **Online Retail II**
(simpler, weaker category signal — fine for CF, weaker for content-based).

## 2. Run locally

### ML pipeline (only needed if you change the data or retrain)
```bash
cd ml
pip install -r requirements.txt
python generate_data.py            # or plug in real Olist CSVs, see above
jupyter nbconvert --to notebook --execute --inplace hybrid_recommender.ipynb
# writes backend/data/*.json
```

### Backend
```bash
cd backend
npm install
npm start        # http://localhost:4000
```

### Frontend
```bash
cd frontend
npm install
cp .env.example .env   # set VITE_API_URL=http://localhost:4000 for local dev
npm run dev       # http://localhost:5173
```

### Or everything via Docker
```bash
docker compose up --build
```

## 3. What to try in the UI

- Switch the **"Shopping as"** dropdown between a returning shopper and the "New visitor"
  option — watch the recommendation strategy badge change from `hybrid_precomputed` to
  `popularity_cold_start`.
- Click into a product, then go back to Home — recent-view based re-ranking (`live_content_based`
  for brand-new shoppers, live boosting on top of the hybrid list for known shoppers) kicks in
  within one request, no retraining.
- `POST /api/products` to add a brand-new product (see below) — it immediately becomes
  recommendable via content similarity, before it has a single interaction.

## 4. API reference

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/products?category=&q=&page=&pageSize=` | Browse/search catalog |
| GET | `/api/products/:id` | Product detail |
| GET | `/api/products/:id/similar?n=` | Content-based similar items |
| POST | `/api/products` | Register a new product (cold-start demo) |
| GET | `/api/recommendations/:customerId?n=&category=` | Hybrid recs, auto-selects strategy |
| GET | `/api/popular?n=&category=` | Popularity fallback |
| POST | `/api/events` | Log a `view`/`cart`/`purchase` event |
| GET | `/api/eval-metrics` | Offline evaluation report from the notebook |

## 5. Evaluation methodology

The notebook holds out each user's **most recent** interaction (time-based split, not random
— a random split would leak future behavior into training) and reports Precision@10,
Recall@10, MAP@10, and NDCG@10 for: popularity baseline, pure collaborative filtering, and
two hybrid blends. See Section 10 of `hybrid_recommender.ipynb` for the numbers on this
dataset, and the "Show model evaluation" panel on the storefront homepage.

## 6. Deployment

- **Backend → Render**: `deploy/render.yaml` blueprint, or any Node host — it's a stateless
  Express app plus a SQLite file (mount a persistent disk if you want event history to
  survive restarts on Render/Railway).
- **Frontend → Vercel**: `frontend/vercel.json` is included; set `VITE_API_URL` to your
  deployed backend URL as an environment variable in the Vercel project.
- **Both → Railway**: point two services at `backend/` and `frontend/` respectively, same
  build/start commands as in `render.yaml`.
- **Docker anywhere**: `docker-compose.yml` runs both locally; each has its own `Dockerfile`
  for pushing to any container host.

## 7. Suggested next steps

- Swap in the real Olist (or H&M) dataset for a credible portfolio project — synthetic data
  is clearly labeled as such throughout.
- Persist the SQLite event log to a managed Postgres/Redis if deploying for real traffic.
- Add implicit `bm25_weight` re-weighting before ALS training (reduces popularity bias).
- A/B the `alpha` blend weight in `hybrid_recommend()` — the notebook already evaluates two
  values side by side as a template for a proper sweep.
