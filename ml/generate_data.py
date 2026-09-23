"""
Generates a synthetic dataset that mirrors the schema of the Kaggle
"Brazilian E-Commerce Public Dataset by Olist" (olistbr/brazilian-ecommerce).

Why synthetic data: this sandbox has no network access to Kaggle. The pipeline
below is written against the REAL Olist schema, so swapping this generated
data for the real CSVs later requires zero code changes -- see README.md
"Using the real Olist dataset" section.

Produces, under ./data/:
  products.csv        product_id, category, price, product_name
  customers.csv        customer_id, signup_date
  order_items.csv      order_id, customer_id, product_id, order_date, price, event_type
  reviews.csv           order_id, product_id, review_score

event_type in {view, cart, purchase} lets us simulate implicit-feedback
strength (purchase > cart > view), same as a real clickstream + orders join.
"""
import numpy as np
import pandas as pd
from faker import Faker
import random
import json

random.seed(42)
np.random.seed(42)
fake = Faker()
Faker.seed(42)

N_CUSTOMERS = 4000
N_PRODUCTS = 600
N_INTERACTIONS = 60000
START_DATE = pd.Timestamp("2024-01-01")
END_DATE = pd.Timestamp("2025-07-01")

CATEGORIES = {
    "electronics": ["Wireless Earbuds", "Bluetooth Speaker", "Phone Case", "USB-C Cable",
                     "Power Bank", "Smart Watch", "Laptop Stand", "Webcam"],
    "home_kitchen": ["Ceramic Mug Set", "Cast Iron Pan", "Knife Block", "Cutting Board",
                      "Coffee Grinder", "Air Fryer", "Blender", "Storage Containers"],
    "fashion_apparel": ["Cotton T-Shirt", "Denim Jacket", "Running Shoes", "Wool Sweater",
                         "Leather Belt", "Sunglasses", "Baseball Cap", "Canvas Backpack"],
    "beauty_health": ["Face Moisturizer", "Vitamin C Serum", "Electric Toothbrush",
                       "Hair Dryer", "Shampoo Bar", "Yoga Mat", "Resistance Bands"],
    "books_media": ["Mystery Novel", "Cookbook", "Sketchbook", "Board Game",
                     "Puzzle 1000pc", "Journal"],
    "toys_baby": ["Building Blocks", "Plush Toy", "Baby Monitor", "Stroller Organizer",
                  "Educational Tablet", "Wooden Puzzle"],
    "sports_outdoors": ["Yoga Block", "Camping Tent", "Water Bottle", "Hiking Backpack",
                         "Dumbbell Set", "Bike Helmet"],
}

# ---- products ----
rows = []
pid = 1
for cat, names in CATEGORIES.items():
    n_this_cat = max(4, N_PRODUCTS // len(CATEGORIES))
    for _ in range(n_this_cat):
        base_name = random.choice(names)
        brand = fake.company().split(",")[0].split(" ")[0]
        product_name = f"{brand} {base_name}"
        price = round(np.random.lognormal(mean=3.2, sigma=0.6), 2)
        rows.append({
            "product_id": f"P{pid:05d}",
            "category": cat,
            "product_name": product_name,
            "price": price,
            # created_at lets us simulate "newly added product" cold start
            "created_at": fake.date_between(start_date=START_DATE.date(), end_date=END_DATE.date()).isoformat(),
        })
        pid += 1
products = pd.DataFrame(rows).iloc[:N_PRODUCTS].reset_index(drop=True)

# ---- customers ----
customers = pd.DataFrame({
    "customer_id": [f"C{ i:05d}".replace(" ", "0") for i in range(1, N_CUSTOMERS + 1)],
    "signup_date": [fake.date_between(start_date=START_DATE.date(), end_date=END_DATE.date()).isoformat()
                     for _ in range(N_CUSTOMERS)],
})

# ---- interactions (view/cart/purchase) with category affinity per customer ----
# each customer has 1-3 preferred categories -> realistic clustered behaviour
cat_list = list(CATEGORIES.keys())
customer_prefs = {c: random.sample(cat_list, k=random.randint(1, 3)) for c in customers["customer_id"]}

interaction_rows = []
event_weights = {"view": 0.55, "cart": 0.25, "purchase": 0.20}
products_by_cat = {c: products[products.category == c]["product_id"].tolist() for c in cat_list}

for _ in range(N_INTERACTIONS):
    cust = random.choice(customers["customer_id"].tolist())
    prefs = customer_prefs[cust]
    # 80% chance interaction is within preferred category (signal for content-based model)
    if random.random() < 0.8:
        cat = random.choice(prefs)
    else:
        cat = random.choice(cat_list)
    product_id = random.choice(products_by_cat[cat])
    event_type = random.choices(list(event_weights.keys()), weights=list(event_weights.values()))[0]
    order_date = fake.date_time_between(start_date=START_DATE.to_pydatetime(), end_date=END_DATE.to_pydatetime())
    price = float(products.loc[products.product_id == product_id, "price"].values[0])
    interaction_rows.append({
        "order_id": f"O{len(interaction_rows)+1:06d}",
        "customer_id": cust,
        "product_id": product_id,
        "event_type": event_type,
        "order_date": order_date.isoformat(),
        "price": price,
    })

order_items = pd.DataFrame(interaction_rows)

# ---- reviews (only for purchases) ----
purchases = order_items[order_items.event_type == "purchase"]
reviews = pd.DataFrame({
    "order_id": purchases["order_id"],
    "product_id": purchases["product_id"],
    "review_score": np.random.choice([1, 2, 3, 4, 5], size=len(purchases), p=[0.03, 0.05, 0.12, 0.35, 0.45]),
})

import os
os.makedirs("data", exist_ok=True)
products.to_csv("data/products.csv", index=False)
customers.to_csv("data/customers.csv", index=False)
order_items.to_csv("data/order_items.csv", index=False)
reviews.to_csv("data/reviews.csv", index=False)

print("products:", products.shape)
print("customers:", customers.shape)
print("order_items:", order_items.shape)
print("reviews:", reviews.shape)
print(order_items.event_type.value_counts())
