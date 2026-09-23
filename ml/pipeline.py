# %% [markdown]
# # Hybrid Product Recommender — E-Commerce
#
# This notebook builds a **hybrid recommender** (collaborative filtering + content-based),
# handles **cold start** for new users/products, evaluates with **Precision@K, Recall@K, MAP@K,
# NDCG@K**, and exports lightweight JSON artifacts that a Node.js API serves at request time
# (no Python needed in production — see `backend/`).
#
# **Dataset schema** (mirrors Kaggle *Olist Brazilian E-Commerce*; see `generate_data.py` for how
# this sample was built, and `README.md` for swapping in the real Kaggle CSVs):
# - `products.csv`: product_id, category, product_name, price, created_at
# - `customers.csv`: customer_id, signup_date
# - `order_items.csv`: order_id, customer_id, product_id, event_type (view/cart/purchase), order_date, price
# - `reviews.csv`: order_id, product_id, review_score

# %%
import json
import os
import numpy as np
import pandas as pd
from scipy.sparse import csr_matrix
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity
from sklearn.model_selection import train_test_split
import implicit

RNG = 42
np.random.seed(RNG)

# %% [markdown]
# ## 1. Load data

# %%
products = pd.read_csv("data/products.csv")
customers = pd.read_csv("data/customers.csv")
order_items = pd.read_csv("data/order_items.csv", parse_dates=["order_date"])
reviews = pd.read_csv("data/reviews.csv")

print(products.shape, customers.shape, order_items.shape, reviews.shape)
products.head()

# %% [markdown]
# ## 2. EDA

# %%
print("unique customers:", order_items.customer_id.nunique())
print("unique products:", order_items.product_id.nunique())
print("\nevent_type breakdown:\n", order_items.event_type.value_counts())
print("\ndate range:", order_items.order_date.min(), "-", order_items.order_date.max())
print("\nproducts per category:\n", products.category.value_counts())

# %% [markdown]
# ## 3. Build implicit feedback signal
#
# We collapse `view` / `cart` / `purchase` events into a single weighted interaction
# strength per (customer, product) pair — the standard approach for implicit-feedback
# recommenders (no explicit 1-5 ratings available, which is realistic for most e-commerce
# clickstreams).

# %%
EVENT_WEIGHT = {"view": 1.0, "cart": 3.0, "purchase": 5.0}
order_items["weight"] = order_items["event_type"].map(EVENT_WEIGHT)

interactions = (
    order_items.groupby(["customer_id", "product_id"])["weight"]
    .sum()
    .reset_index()
)
print(interactions.shape)
interactions.head()

# %% [markdown]
# ## 4. Train / test split (time-based, per user)
#
# A random row-split leaks future behaviour into training. Instead we hold out each user's
# **most recent** interaction(s) as the test set — this simulates "predict what they do next",
# which is what a production recommender actually needs to get right.

# %%
order_items_sorted = order_items.sort_values("order_date")
last_interactions = (
    order_items_sorted.groupby(["customer_id", "product_id"])
    .tail(1)  # last event per (user,item) pair, used for temporal ordering
    .sort_values("order_date")
)

test_rows = []
train_mask = pd.Series(True, index=interactions.index)
interactions_indexed = interactions.set_index(["customer_id", "product_id"])

test_frac_users = 0.9  # evaluate on a subset of users’ last interaction for speed
eval_customers = np.random.choice(
    interactions["customer_id"].unique(),
    size=int(len(interactions["customer_id"].unique()) * test_frac_users),
    replace=False,
)

test_pairs = set()
for cust in eval_customers:
    user_hist = last_interactions[last_interactions.customer_id == cust]
    if len(user_hist) < 2:
        continue  # need at least 1 train + 1 test interaction
    held_out = user_hist.iloc[-1]
    test_pairs.add((held_out.customer_id, held_out.product_id))

test_df = interactions[
    interactions.apply(lambda r: (r.customer_id, r.product_id) in test_pairs, axis=1)
]
train_df = interactions.drop(test_df.index)

print("train interactions:", len(train_df), "| test interactions:", len(test_df))

# %% [markdown]
# ## 5. Content-based model (TF-IDF on category + product name)
#
# This is what makes **cold-start for new products** possible: a brand-new item with zero
# interactions still has a category and name, so it gets a similarity score to everything
# else immediately.

# %%
products["content_text"] = (
    products["category"].str.replace("_", " ") + " " + products["product_name"]
)
tfidf = TfidfVectorizer(stop_words="english")
tfidf_matrix = tfidf.fit_transform(products["content_text"])

content_sim = cosine_similarity(tfidf_matrix)
product_index = {pid: i for i, pid in enumerate(products["product_id"])}
index_product = {i: pid for pid, i in product_index.items()}

def similar_products(product_id: str, n: int = 10, exclude_self: bool = True):
    if product_id not in product_index:
        return []
    idx = product_index[product_id]
    scores = list(enumerate(content_sim[idx]))
    scores.sort(key=lambda x: x[1], reverse=True)
    out = []
    for i, s in scores:
        pid = index_product[i]
        if exclude_self and pid == product_id:
            continue
        out.append((pid, float(s)))
        if len(out) >= n:
            break
    return out

similar_products(products.product_id.iloc[0], 5)

# %% [markdown]
# ## 6. Collaborative filtering (ALS matrix factorization)
#
# We use implicit-feedback **Alternating Least Squares** (via the `implicit` library), which
# scales far better than explicit-rating SVD for clickstream-style data and is what the
# original notebook's SVD/SVD++ approach should be replaced with.

# %%
train_customers = sorted(train_df["customer_id"].unique())
train_products = sorted(train_df["product_id"].unique())
cust_id_map = {c: i for i, c in enumerate(train_customers)}
prod_id_map = {p: i for i, p in enumerate(train_products)}
inv_prod_id_map = {i: p for p, i in prod_id_map.items()}
inv_cust_id_map = {i: c for c, i in cust_id_map.items()}

rows = train_df["customer_id"].map(cust_id_map)
cols = train_df["product_id"].map(prod_id_map)
vals = train_df["weight"].values

user_item = csr_matrix((vals, (rows, cols)), shape=(len(train_customers), len(train_products)))

als_model = implicit.als.AlternatingLeastSquares(
    factors=64, regularization=0.05, iterations=20, random_state=RNG
)
als_model.fit(user_item)

def cf_recommend(customer_id: str, n: int = 10):
    if customer_id not in cust_id_map:
        return []  # cold-start user -> handled separately below
    uidx = cust_id_map[customer_id]
    item_ids, scores = als_model.recommend(
        uidx, user_item[uidx], N=n, filter_already_liked_items=True
    )
    return [(inv_prod_id_map[i], float(s)) for i, s in zip(item_ids, scores)]

cf_recommend(train_customers[0], 5)

# %% [markdown]
# ## 7. Popularity baseline (cold-start fallback #1)
#
# For brand-new users with zero history, we cannot personalize — the best we can do is
# recommend what's broadly popular, optionally filtered by category if we know anything
# about the user's context (e.g. landing page category, referral).

# %%
popularity = (
    train_df.groupby("product_id")["weight"].sum().sort_values(ascending=False)
)
popular_products = popularity.index.tolist()

def popularity_recommend(n: int = 10, category: str | None = None):
    if category:
        cat_products = set(products[products.category == category]["product_id"])
        ranked = [p for p in popular_products if p in cat_products]
    else:
        ranked = popular_products
    return ranked[:n]

popularity_recommend(5)

# %% [markdown]
# ## 8. Hybrid scorer
#
# Blends CF score + content-based score (similarity to the user's recent items) into one
# ranked list, then falls back gracefully:
#
# | Situation | Strategy |
# |---|---|
# | Known user, has history | `alpha * CF_score + (1-alpha) * content_score` |
# | New user (cold start) | Popularity, optionally category-filtered from onboarding/landing page |
# | New product (no interactions yet) | Content-based similarity only (it's excluded from CF entirely until it gets interactions) |

# %%
def get_user_recent_items(customer_id: str, k: int = 5):
    hist = order_items[order_items.customer_id == customer_id].sort_values("order_date", ascending=False)
    return hist["product_id"].head(k).tolist()

def content_score_for_user(customer_id: str, candidate_products, k_recent: int = 5):
    recent = get_user_recent_items(customer_id, k_recent)
    if not recent:
        return {p: 0.0 for p in candidate_products}
    recent_idx = [product_index[p] for p in recent if p in product_index]
    if not recent_idx:
        return {p: 0.0 for p in candidate_products}
    sims = content_sim[recent_idx].mean(axis=0)
    return {p: float(sims[product_index[p]]) for p in candidate_products if p in product_index}

def hybrid_recommend(customer_id: str, n: int = 10, alpha: float = 0.6):
    """alpha weights CF vs content-based. Falls back to popularity for cold-start users."""
    if customer_id not in cust_id_map:
        return [(p, 0.0) for p in popularity_recommend(n)]

    cf_results = dict(cf_recommend(customer_id, n=n * 3))
    if not cf_results:
        return [(p, 0.0) for p in popularity_recommend(n)]

    content_results = content_score_for_user(customer_id, cf_results.keys())

    def normalize(d):
        if not d:
            return d
        vals = np.array(list(d.values()))
        lo, hi = vals.min(), vals.max()
        if hi - lo < 1e-9:
            return {k: 0.5 for k in d}
        return {k: (v - lo) / (hi - lo) for k, v in d.items()}

    cf_norm = normalize(cf_results)
    content_norm = normalize(content_results)

    blended = {
        p: alpha * cf_norm.get(p, 0) + (1 - alpha) * content_norm.get(p, 0)
        for p in cf_results
    }
    ranked = sorted(blended.items(), key=lambda x: x[1], reverse=True)[:n]
    return ranked

hybrid_recommend(train_customers[0], 5)

# %% [markdown]
# ## 9. Cold-start: brand-new product
#
# A product with zero interactions can still be recommended via content similarity to
# whatever the user has engaged with — no CF signal required.

# %%
def recommend_including_new_product(customer_id: str, new_product_id: str, n: int = 10):
    base = hybrid_recommend(customer_id, n=n - 1)
    recent = get_user_recent_items(customer_id, 3)
    if recent and new_product_id in product_index:
        recent_idx = [product_index[p] for p in recent if p in product_index]
        new_score = float(content_sim[recent_idx, product_index[new_product_id]].mean())
    else:
        new_score = 0.0
    return sorted(base + [(new_product_id, new_score)], key=lambda x: x[1], reverse=True)

# demo: pretend the last product in the catalog was just added with no interactions
demo_new_product = products["product_id"].iloc[-1]
recommend_including_new_product(train_customers[0], demo_new_product, 5)

# %% [markdown]
# ## 10. Evaluation — Precision@K, Recall@K, MAP@K, NDCG@K
#
# We evaluate against the held-out **last interaction per user** (Section 4). Because each
# user typically has only 1 relevant held-out item, Recall@K and Precision@K behave as
# hit-rate variants here — standard for implicit-feedback, sparse ground truth.

# %%
def precision_at_k(recommended, relevant, k):
    rec_k = recommended[:k]
    if not rec_k:
        return 0.0
    hits = len(set(rec_k) & set(relevant))
    return hits / k

def recall_at_k(recommended, relevant, k):
    if not relevant:
        return 0.0
    rec_k = recommended[:k]
    hits = len(set(rec_k) & set(relevant))
    return hits / len(relevant)

def average_precision_at_k(recommended, relevant, k):
    rec_k = recommended[:k]
    if not relevant:
        return 0.0
    score, hits = 0.0, 0
    for i, p in enumerate(rec_k, start=1):
        if p in relevant:
            hits += 1
            score += hits / i
    return score / min(len(relevant), k)

def ndcg_at_k(recommended, relevant, k):
    rec_k = recommended[:k]
    dcg = sum(1.0 / np.log2(i + 2) for i, p in enumerate(rec_k) if p in relevant)
    idcg = sum(1.0 / np.log2(i + 2) for i in range(min(len(relevant), k)))
    return dcg / idcg if idcg > 0 else 0.0

# %%
def evaluate(recommend_fn, test_df, k=10, max_users=800):
    ground_truth = test_df.groupby("customer_id")["product_id"].apply(set)
    users = [u for u in ground_truth.index if u in cust_id_map][:max_users]

    precisions, recalls, aps, ndcgs = [], [], [], []
    for u in users:
        relevant = ground_truth[u]
        recs = [p for p, _ in recommend_fn(u, n=k)]
        precisions.append(precision_at_k(recs, relevant, k))
        recalls.append(recall_at_k(recs, relevant, k))
        aps.append(average_precision_at_k(recs, relevant, k))
        ndcgs.append(ndcg_at_k(recs, relevant, k))

    return {
        "n_users_evaluated": len(users),
        f"Precision@{k}": float(np.mean(precisions)),
        f"Recall@{k}": float(np.mean(recalls)),
        f"MAP@{k}": float(np.mean(aps)),
        f"NDCG@{k}": float(np.mean(ndcgs)),
    }

results = {}
results["popularity_baseline"] = evaluate(lambda u, n: [(p, 0) for p in popularity_recommend(n)], test_df, k=10)
results["collaborative_filtering"] = evaluate(lambda u, n: cf_recommend(u, n), test_df, k=10)
results["hybrid (alpha=0.6)"] = evaluate(lambda u, n: hybrid_recommend(u, n, alpha=0.6), test_df, k=10)
results["hybrid (alpha=0.3, content-heavy)"] = evaluate(lambda u, n: hybrid_recommend(u, n, alpha=0.3), test_df, k=10)

pd.DataFrame(results).T

# %% [markdown]
# The hybrid model should outperform the popularity baseline and roughly match or beat
# pure CF on NDCG/MAP, while additionally solving cold-start (which pure CF structurally
# cannot do). Re-run with different `alpha` values to tune the CF/content blend for your
# actual data's sparsity.

# %% [markdown]
# ## 11. Export artifacts for the Node.js backend
#
# The API does **not** run Python or retrain models at request time. Everything below is
# precomputed here and loaded as static JSON by `backend/`. Real-time personalization
# (recent clicks) is then handled cheaply in Node by re-ranking these precomputed
# candidates against the session's last few events — see `backend/src/recommend.js`.

# %%
os.makedirs("../backend/data", exist_ok=True)

# 11.1 products catalog
products.drop(columns=["content_text"]).to_json("../backend/data/products.json", orient="records", indent=2)

# 11.2 top-N content-similar items per product (used for "similar products" + new-item cold start)
TOP_N_SIM = 12
item_similar = {}
for pid in products["product_id"]:
    item_similar[pid] = [
        {"product_id": p, "score": round(s, 4)} for p, s in similar_products(pid, TOP_N_SIM)
    ]
with open("../backend/data/item_similarity.json", "w") as f:
    json.dump(item_similar, f)

# 11.3 precomputed hybrid top-N per known user (fast lookup; Node re-ranks with live events on top)
TOP_N_USER = 20
user_recs = {}
for cust in train_customers:
    user_recs[cust] = [
        {"product_id": p, "score": round(s, 4)} for p, s in hybrid_recommend(cust, TOP_N_USER)
    ]
with open("../backend/data/user_recommendations.json", "w") as f:
    json.dump(user_recs, f)

# 11.4 popularity fallback (overall + per category) for cold-start users
popularity_export = {
    "overall": popularity_recommend(30),
    "by_category": {
        cat: popularity_recommend(30, category=cat) for cat in products["category"].unique()
    },
}
with open("../backend/data/popularity.json", "w") as f:
    json.dump(popularity_export, f)

# 11.5 evaluation report (surfaced in the frontend "How it works" panel)
with open("../backend/data/eval_metrics.json", "w") as f:
    json.dump(results, f, indent=2)

print("Exported artifacts to backend/data/:")
for f in os.listdir("../backend/data"):
    print(" -", f)
