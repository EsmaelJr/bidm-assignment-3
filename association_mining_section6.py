#!/usr/bin/env python3
"""
BIDM Assignment 3 - association mining pipeline (Section 6).

Pure-Python implementations of the two algorithms behind the dashboard:

    * Apriori    - level-wise candidate generation with subset pruning
    * FP-Growth  - F-list ordering, FP-tree construction, conditional pattern bases

Both return the same dict of frequent itemsets, which makes them easy to check
against each other. On top of that the script derives association rules
(support / confidence / lift), the closed and maximal patterns, and - when
plotly is installed - writes an interactive HTML chart.

Usage
-----
    python association_mining_section6.py                # run the built-in examples
    python association_mining_section6.py data/bookstore.csv --min-sup 0.3 --min-conf 0.5

The CSV format is one transaction per row:  tid,item1,item2,...
A row without a tid is also accepted (every cell is an item).

No third-party package is required for the mining itself. `mlxtend` and
`plotly` are used only when they happen to be installed.
"""

from __future__ import annotations

import argparse
import csv
import itertools
import os
import re
import sys
from collections import defaultdict

# --------------------------------------------------------------------------- #
# Datasets used in the dashboard and in the Section 6 worked examples
# --------------------------------------------------------------------------- #

BOOKSTORE = [
    ["Book1", "Book3", "Book2", "Book4"],
    ["Book2", "Book3", "Book1"],
    ["Book5", "Book2"],
    ["Book2", "Book3", "Book4", "Book5"],
    ["Book5", "Book3"],
    ["Book2", "Book4", "Book3"],
    ["Book3", "Book4"],
    ["Book2", "Book1", "Book4"],
    ["Book4", "Book3"],
    ["Book3", "Book2", "Book1"],
]

FP_EXAMPLE = [
    ["E", "K", "M", "N", "O", "Y"],
    ["D", "E", "K", "N", "O", "Y"],
    ["A", "E", "K", "M"],
    ["C", "K", "M", "U", "Y"],
    ["C", "E", "I", "K", "O", "O"],
]


# --------------------------------------------------------------------------- #
# Apriori
# --------------------------------------------------------------------------- #

def support_count(transactions, candidate):
    """Number of transactions containing every item of `candidate`."""
    wanted = set(candidate)
    return sum(1 for t in transactions if wanted <= set(t))


def apriori(transactions, min_sup_count, max_len=4):
    """Level-wise frequent itemset mining with candidate pruning."""
    transactions = [set(t) for t in transactions]
    freq = {}

    counts = defaultdict(int)
    for t in transactions:
        for item in t:
            counts[item] += 1
    level = [frozenset([item]) for item, c in counts.items() if c >= min_sup_count]
    for itemset in level:
        freq[itemset] = counts[next(iter(itemset))]

    k = 2
    while level and k <= max_len:
        candidates = set()
        for a, b in itertools.combinations(level, 2):
            union = a | b
            if len(union) != k:
                continue
            # prune: every (k-1)-subset must already be frequent
            if all(frozenset(sub) in freq for sub in itertools.combinations(union, k - 1)):
                candidates.add(union)
        next_level = []
        for cand in candidates:
            c = support_count(transactions, cand)
            if c >= min_sup_count:
                freq[frozenset(cand)] = c
                next_level.append(frozenset(cand))
        level = next_level
        k += 1
    return freq


# --------------------------------------------------------------------------- #
# FP-Growth
# --------------------------------------------------------------------------- #

class FPNode:
    __slots__ = ("item", "count", "children", "parent")

    def __init__(self, item, parent):
        self.item = item
        self.count = 0
        self.children = {}
        self.parent = parent


def build_fp_tree(transactions, min_sup_count):
    counts = defaultdict(int)
    for t in transactions:
        for item in set(t):
            counts[item] += 1
    f_list = sorted(((item, c) for item, c in counts.items() if c >= min_sup_count),
                    key=lambda kv: (-kv[1], kv[0]))
    rank = {item: i for i, (item, _) in enumerate(f_list)}

    root = FPNode(None, None)
    for t in transactions:
        items = sorted({i for i in t if i in rank}, key=lambda i: rank[i])
        node = root
        for item in items:
            child = node.children.get(item)
            if child is None:
                child = FPNode(item, node)
                node.children[item] = child
            child.count += 1
            node = child
    return root


def _all_nodes(node):
    out = []
    stack = [node]
    while stack:
        cur = stack.pop()
        for child in cur.children.values():
            out.append(child)
            stack.append(child)
    return out


def _mine(prefix, nodes, min_sup_count, freq):
    by_item = defaultdict(list)
    for n in nodes:
        by_item[n.item].append(n)

    entries = []
    for item, ns in by_item.items():
        total = sum(n.count for n in ns)
        if total >= min_sup_count:
            entries.append((item, ns, total))
    entries.sort(key=lambda e: (-e[2], e[0]))

    for item, ns, total in entries:
        itemset = frozenset(prefix | {item})
        freq[itemset] = total

        # conditional pattern base
        cpb = []
        for n in ns:
            path = []
            p = n.parent
            while p is not None and p.item is not None:
                path.append(p.item)
                p = p.parent
            if path:
                cpb.append((path, n.count))
        if not cpb:
            continue

        path_counts = defaultdict(int)
        for path, count in cpb:
            for it in set(path):
                path_counts[it] += count
        keep = {it for it, c in path_counts.items() if c >= min_sup_count}
        if not keep:
            continue
        order = {it: i for i, (it, _) in enumerate(
            sorted(((i, c) for i, c in path_counts.items() if i in keep),
                   key=lambda kv: (-kv[1], kv[0])))}

        sub_root = FPNode(None, None)
        for path, count in cpb:
            items = sorted({i for i in path if i in keep}, key=lambda i: order[i])
            node = sub_root
            for it in items:
                child = node.children.get(it)
                if child is None:
                    child = FPNode(it, node)
                    node.children[it] = child
                child.count += count
                node = child

        sub_nodes = _all_nodes(sub_root)
        if sub_nodes:
            _mine(itemset, sub_nodes, min_sup_count, freq)


def fpgrowth(transactions, min_sup_count):
    transactions = [set(t) for t in transactions]
    freq = {}
    root = build_fp_tree(transactions, min_sup_count)
    nodes = _all_nodes(root)
    if nodes:
        _mine(frozenset(), nodes, min_sup_count, freq)
    return freq


# --------------------------------------------------------------------------- #
# Rules, closed and maximal patterns
# --------------------------------------------------------------------------- #

def association_rules(freq, n_tx, min_conf=0.0):
    rules = []
    for itemset, sup in freq.items():
        if len(itemset) < 2:
            continue
        for r in range(1, len(itemset)):
            for antecedent in itertools.combinations(sorted(itemset), r):
                ant = frozenset(antecedent)
                con = itemset - ant
                ant_sup = freq.get(ant)
                con_sup = freq.get(con)
                if not ant_sup or not con_sup:
                    continue
                confidence = sup / ant_sup
                if confidence < min_conf:
                    continue
                lift = confidence / (con_sup / n_tx)
                rules.append({
                    "antecedent": ant,
                    "consequent": con,
                    "support": sup / n_tx,
                    "confidence": confidence,
                    "lift": lift,
                })
    rules.sort(key=lambda r: (-r["lift"], -r["confidence"]))
    return rules


def closed_and_maximal(freq):
    closed, maximal = [], []
    for itemset, sup in freq.items():
        has_superset = False
        same_support_superset = False
        for other, other_sup in freq.items():
            if len(other) <= len(itemset) or not itemset < other:
                continue
            has_superset = True
            if other_sup == sup:
                same_support_superset = True
                break
        if not same_support_superset:
            closed.append(itemset)
        if not has_superset:
            maximal.append(itemset)
    return closed, maximal


# --------------------------------------------------------------------------- #
# Reporting
# --------------------------------------------------------------------------- #

def fmt_set(itemset):
    return "{" + ", ".join(sorted(itemset)) + "}"


def report(title, transactions, min_sup_count, min_conf):
    n_tx = len(transactions)
    print("=" * 78)
    print(title)
    print(f"transactions = {n_tx}   min_sup = {min_sup_count} "
          f"({min_sup_count / n_tx:.0%})   min_conf = {min_conf:.0%}")
    print("=" * 78)

    apriori_freq = apriori(transactions, min_sup_count)
    fp_freq = fpgrowth(transactions, min_sup_count)

    agree = set(apriori_freq) == set(fp_freq)
    support_agree = all(apriori_freq[k] == fp_freq[k] for k in apriori_freq if k in fp_freq)
    print(f"Apriori   : {len(apriori_freq)} frequent itemsets")
    print(f"FP-Growth : {len(fp_freq)} frequent itemsets")
    print(f"agreement : {'identical itemsets and supports' if agree and support_agree else 'MISMATCH'}")
    if not (agree and support_agree):
        print("  only in Apriori:", [fmt_set(s) for s in set(apriori_freq) - set(fp_freq)])
        print("  only in FP-Growth:", [fmt_set(s) for s in set(fp_freq) - set(apriori_freq)])

    closed, maximal = closed_and_maximal(apriori_freq)
    print(f"closed patterns  : {len(closed)}")
    print(f"maximal patterns : {len(maximal)}")

    print("\nFrequent itemsets (support count, support %)")
    for itemset in sorted(apriori_freq, key=lambda s: (len(s), -apriori_freq[s])):
        c = apriori_freq[itemset]
        print(f"  {fmt_set(itemset):<42} {c:>3}   {c / n_tx:6.1%}")

    rules = association_rules(apriori_freq, n_tx, min_conf)
    print(f"\nAssociation rules meeting min_conf ({len(rules)})")
    for r in rules[:25]:
        print(f"  {fmt_set(r['antecedent'])} => {fmt_set(r['consequent']):<28} "
              f"sup {r['support']:6.1%}  conf {r['confidence']:6.1%}  lift {r['lift']:5.2f}")
    if len(rules) > 25:
        print(f"  ... {len(rules) - 25} more")
    return apriori_freq, rules


def check_against_deck():
    """Reproduce the numbers from the Section 6 worked examples."""
    print("\n" + "#" * 78)
    print("# Validation against the Section 6 worked examples")
    print("#" * 78)

    freq = apriori(BOOKSTORE, 3)
    singles = {next(iter(s)): c for s, c in freq.items() if len(s) == 1}
    pairs = {s: c for s, c in freq.items() if len(s) == 2}
    expected_singles = {"Book1": 4, "Book2": 7, "Book3": 8, "Book4": 6, "Book5": 3}
    print("\nQ2 bookstore, min_sup = 3")
    print("  1-itemsets :", dict(sorted(singles.items())))
    print("  matches the deck's L1:", singles == expected_singles)
    print(f"  frequent pairs: {len(pairs)} (deck answer: 5) ->",
          sorted(fmt_set(s) for s in pairs))

    fp_freq = fpgrowth(FP_EXAMPLE, 3)
    f_list = sorted(((next(iter(s)), c) for s, c in fp_freq.items() if len(s) == 1),
                    key=lambda kv: -kv[1])
    print("\nQ1 FP-Growth example, min_sup = 3")
    print("  F-List:", f_list, " (deck answer: K5, E4, M3, O3, Y3)")
    print("  note: the duplicate O inside T5 is counted once, as in the deck")


def load_csv(path):
    transactions = []
    with open(path, newline="", encoding="utf-8") as fh:
        for row in csv.reader(fh):
            cells = [c.strip() for c in row if c and c.strip()]
            if not cells:
                continue
            # skip a header row such as tid,item1,item2,...
            if any(re.match(r"^item\d+$", c, re.I) for c in cells):
                continue
            # first cell is a transaction id when it looks like one
            first = cells[0]
            if first.lower() in ("tid", "id", "transaction", "order", "order_id"):
                cells = cells[1:]
            elif len(cells) > 1 and re.match(r"^(ord)?\d+$", first, re.I):
                cells = cells[1:]
            if cells:
                transactions.append(cells)
    return transactions


def find_data_file(here, name):
    """Look for a data file next to the script, then in a data/ subfolder."""
    for candidate in (os.path.join(here, name), os.path.join(here, "data", name)):
        if os.path.exists(candidate):
            return candidate
    return None


def ticket_summary(menu_path, orders):
    """Average basket size and average ticket when a price list is available."""
    if not menu_path or not os.path.exists(menu_path):
        return
    price = {}
    with open(menu_path, newline="", encoding="utf-8") as fh:
        for row in csv.DictReader(fh):
            price[row["item"]] = float(row["price_egp"])
    tickets = [sum(price.get(i, 0) for i in order) for order in orders]
    sizes = [len(order) for order in orders]
    if not tickets:
        return
    print(f"\naverage basket : {sum(sizes) / len(sizes):.2f} items per order")
    print(f"average ticket : {sum(tickets) / len(tickets):.0f} EGP per order")
    print(f"largest order  : {max(tickets):.0f} EGP")


def plot_rules(rules, path="rule_bubble_matrix.html"):
    """Optional: interactive support/confidence/lift bubble matrix (needs plotly)."""
    try:
        import plotly.graph_objects as go
    except ImportError:
        print("\nplotly is not installed - skipping the chart export "
              "(pip install plotly to enable it)")
        return None
    if not rules:
        print("\nno rules to plot")
        return None
    fig = go.Figure(go.Scatter(
        x=[r["support"] * 100 for r in rules],
        y=[r["confidence"] * 100 for r in rules],
        mode="markers",
        marker=dict(
            size=[10 + 8 * r["lift"] for r in rules],
            color=[r["lift"] for r in rules],
            colorscale="Viridis",
            showscale=True,
            colorbar=dict(title="Lift"),
        ),
        text=[f"{fmt_set(r['antecedent'])} => {fmt_set(r['consequent'])}" for r in rules],
        hovertemplate="<b>%{text}</b><br>support %{x:.1f}%<br>"
                      "confidence %{y:.1f}%<extra></extra>",
    ))
    fig.update_layout(
        title="Support - Confidence - Lift bubble matrix",
        xaxis_title="Support (%)",
        yaxis_title="Confidence (%)",
        template="plotly_dark",
    )
    fig.write_html(path)
    print(f"\nchart written to {path}")
    return path


def main(argv=None):
    parser = argparse.ArgumentParser(description="Apriori and FP-Growth on transactional data")
    parser.add_argument("csv", nargs="?", help="optional CSV of transactions (one per row)")
    parser.add_argument("--min-sup", type=float, default=None,
                        help="minimum support as a fraction, e.g. 0.3 (default 3 transactions)")
    parser.add_argument("--min-conf", type=float, default=0.5, help="minimum confidence (default 0.5)")
    parser.add_argument("--chart", action="store_true", help="also write an interactive plotly chart")
    args = parser.parse_args(argv)

    if args.csv:
        transactions = load_csv(args.csv)
        if not transactions:
            print(f"no transactions found in {args.csv}")
            return 1
        min_count = max(1, round(args.min_sup * len(transactions))) if args.min_sup else 3
        freq, rules = report(os.path.basename(args.csv), transactions, min_count, args.min_conf)
        if args.chart:
            plot_rules(rules)
        return 0

    # no file given: run the restaurant orders that feed the dashboard, then the
    # two Section 6 worked examples
    here = os.path.dirname(os.path.abspath(__file__))
    orders_path = find_data_file(here, "orders.csv")
    if orders_path:
        orders = load_csv(orders_path)
        min_count = max(1, round(0.04 * len(orders)))
        report("El Baraka Fried Chicken - dashboard orders", orders, min_count, 0.4)
        ticket_summary(find_data_file(here, "menu.csv"), orders)
    else:
        print("data/orders.csv not found - skipping the restaurant orders\n")

    report("Section 6, Question 2 - bookstore sales (Apriori and FP-Growth)",
           BOOKSTORE, 3, 0.5)
    report("Section 6, Question 1 - FP-Growth example dataset",
           FP_EXAMPLE, 3, 0.5)
    check_against_deck()
    return 0


if __name__ == "__main__":
    sys.exit(main())
