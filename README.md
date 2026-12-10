# BIDM Assignment 3 - Association Mining Dashboard

An interactive market-basket dashboard for Section 6 (Association Mining, Apriori,
FP-Growth and modern rule visualisations), built on the order history of a fried
chicken restaurant. The page mines the data in the browser: no server, no build
step, no CDN - open `index.html` and it runs.

**Submission details** (fill these in before submitting)

- Student name: TODO - full name as registered
- Student ID: TODO - student ID number
- Course: BIDM - Section 6

![Dashboard](screenshot.png)

## What the dashboard does

- Pick a dataset, then move the **minimum support** and **minimum confidence**
  sliders. Every number, table and chart recomputes instantly.
- Switch between **Apriori** and **FP-Growth** to see that both produce the same
  frequent itemsets, with their run times shown side by side.
- KPI cards: orders, distinct items, frequent itemsets, closed patterns, maximal
  patterns, association rules, average lift and average basket value in EGP.
- Tables: every frequent itemset with its support count and support percentage,
  labelled `closed` or `maximal`, and every rule with support, confidence and lift.
- Charts: a support-confidence-lift **bubble matrix**, a **rule network** where
  edge colour marks lift above or below 1, and a **Sankey purchase flow** from
  antecedent to consequent.
- A **menu and price list** at the bottom of the page, so it is clear what a
  basket is made of.

## The restaurant data

The default dataset is **El Baraka Fried Chicken**: 500 orders, 25 menu items,
3.94 items per order and an average ticket of about 284 EGP. Each row of
`orders.csv` is one order - one customer, one ticket - and lists the items
that appeared in it. Quantities are collapsed: if a family orders three colas,
`Cola` appears once, because association mining works on set membership.

The orders were generated with the kind of structure a real chicken shop has:

- family and bucket orders pull sides (fries, coleslaw, mac and cheese, rice,
  garlic bread), drinks and sauces, so bucket rules come out strong
  (`Family Bucket` with `Coleslaw`, lift 4.1)
- wings pull ranch (`12 Wings` with `Ranch`, lift 3.8)
- sandwiches and burgers pull fries and cola (`Spicy Sandwich` with `Fries`, lift 1.8)
- water, salad and the brownie are close to independent, so their rules sit at or
  below lift 1 (`Water` with `Fries`, lift 0.62), which is what makes the lift
  column worth reading

### Menu and prices (EGP)

| Item in the data | Menu entry | Category | Price |
| --- | --- | --- | --- |
| Quarter Chicken | Quarter Chicken (2 pieces) | Chicken | 70 |
| Half Chicken | Half Chicken (4 pieces) | Chicken | 130 |
| 8 Piece Bucket | 8 Piece Fried Chicken Bucket | Buckets | 320 |
| 12 Piece Bucket | 12 Piece Fried Chicken Bucket | Buckets | 450 |
| Family Bucket | Family Bucket (16 pieces) | Buckets | 590 |
| 6 Wings | 6 Buffalo Wings | Wings and Tenders | 110 |
| 12 Wings | 12 Buffalo Wings | Wings and Tenders | 200 |
| Tenders (5) | Chicken Tenders (5 pieces) | Wings and Tenders | 120 |
| Chicken Sandwich | Classic Chicken Sandwich | Sandwiches and Burgers | 85 |
| Spicy Sandwich | Spicy Chicken Sandwich | Sandwiches and Burgers | 90 |
| Chicken Burger | Grilled Chicken Burger | Sandwiches and Burgers | 95 |
| Zinger Burger | Zinger Burger | Sandwiches and Burgers | 105 |
| Fries | French Fries | Sides | 40 |
| Coleslaw | Coleslaw | Sides | 30 |
| Mac and Cheese | Mac and Cheese | Sides | 55 |
| Garlic Bread | Garlic Bread | Sides | 35 |
| Rice | Seasoned Rice | Sides | 30 |
| Salad | Garden Salad | Sides | 45 |
| Ranch | Ranch Sauce | Sauces | 15 |
| BBQ Sauce | BBQ Sauce | Sauces | 15 |
| Hot Sauce | Hot Sauce | Sauces | 12 |
| Cola | Cola | Drinks | 25 |
| Water | Bottled Water | Drinks | 15 |
| Lemonade | Fresh Lemonade | Drinks | 30 |
| Brownie | Chocolate Brownie | Dessert | 45 |

The same list is in `menu.csv` (`item, menu_name, category, price_egp`).

## Datasets in the selector

1. **El Baraka Fried Chicken (500 orders)** - the restaurant orders described above,
   and what the dashboard opens with.
2. **Bookstore sales (10 transactions)** - the worked dataset from Section 6,
   Question 2. At `min_sup = 3` (30%) it gives the deck's answer: 5 frequent
   1-itemsets and 5 frequent pairs.
3. **FP-Growth example (5 transactions)** - Section 6, Question 1. At
   `min_sup = 3` the F-List is `K(5), E(4), M(3), O(3), Y(3)`, and the duplicate
   `O` inside transaction T5 counts once, exactly as the deck notes.

## Files

| Path | What it is |
| --- | --- |
| `index.html` | The dashboard page: layout, styles, KPI cards, chart and table containers, menu card |
| `app.js` | Apriori, FP-Growth, rule generation, closed/maximal detection and all rendering |
| `plotly.min.js` | Plotly, vendored so the page works offline and on Pages without a CDN |
| `datasets.js` | The three datasets and the menu, loaded as a script so `file://` works too |
| `orders.csv` | The 500 restaurant orders, one order per row |
| `menu.csv` | The menu and price list |
| `bookstore.csv`, `fp_example.csv` | The two Section 6 datasets as CSV |
| `association_mining_section6.py` | The same pipeline in Python: Apriori, FP-Growth, rules, closed/maximal, ticket summary, optional Plotly chart |
| `screenshot.png` | Screenshot of the rendered dashboard |

## How the numbers are produced

Support, confidence and lift use the Section 6 formulas:

```
support(X => Y)    = P(X u Y) = |orders containing X and Y| / N
confidence(X => Y) = P(Y | X) = support(X u Y) / support(X)
lift(X => Y)       = support(X u Y) / (support(X) x support(Y))
                   = confidence(X => Y) / support(Y)
```

- **Apriori** builds candidate itemsets level by level from the frequent
  `(k-1)`-itemsets, prunes any candidate with an infrequent subset, then counts
  support in one pass over the transactions.
- **FP-Growth** sorts items by descending frequency (the F-list), builds the
  FP-tree in a single scan, and mines each item's conditional pattern base and
  conditional FP-tree recursively. It never generates candidates.
- **Closed patterns** are frequent itemsets with no frequent superset of the
  same support (lossless compression). **Maximal patterns** have no frequent
  superset at all (lossy, but the shortest summary).
- Itemset length is capped at 4 in both implementations so the two algorithms
  are compared on the same search space.

A rule is co-occurrence, not causality, and `X => Y` can have a completely
different confidence from `Y => X`. Lift above 1 means positive correlation,
1 means independent, below 1 means negative.

## Validation

Run the Python pipeline with no arguments:

```bash
python association_mining_section6.py
```

It mines the restaurant orders from `orders.csv` (Apriori and FP-Growth,
both reporting 123 frequent itemsets at `min_sup = 4%`, identical itemsets and
supports), prints the average basket and ticket, then reproduces the two Section 6
worked examples:

- bookstore dataset, `min_sup = 3`: 5 frequent 1-itemsets with counts
  `Book1 4, Book2 7, Book3 8, Book4 6, Book5 3`, 5 frequent pairs, 2 frequent
  triples - identical for Apriori and FP-Growth.
- FP-Growth example, `min_sup = 3`: F-List `K(5), E(4), M(3), O(3), Y(3)`.

The dashboard runs the same cross-check on every dataset: switch the algorithm
and the frequent-itemset count stays the same, with both run times printed under
the formula card.

With your own data:

```bash
python association_mining_section6.py orders.csv --min-sup 0.04 --min-conf 0.4 --chart
```

The CSV is one transaction per row, `id,item1,item2,...`.

## Run it locally

Open `index.html` directly in a browser, or serve the folder:

```bash
python -m http.server 8000
# then http://localhost:8000
```

## Publish on GitHub Pages

1. Create a public repository and upload the contents of this folder to the
   repository root (`index.html` must be at the top level).
2. Repository **Settings -> Pages -> Source: Deploy from a branch**,
   branch `main`, folder `/ (root)`, then **Save**.
3. After the first build the site is served at
   `https://YOUR-USERNAME.github.io/YOUR-REPO/`.

`.nojekyll` is included so Pages serves the files as they are.
