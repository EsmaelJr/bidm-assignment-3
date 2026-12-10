/* =========================================================================
   BIDM Assignment 3 - Association mining dashboard
   Everything runs in the browser. Two independent implementations:
     - Apriori   (level-wise candidate generation with subset pruning)
     - FP-Growth (F-list ordering, FP-tree, conditional pattern bases)
   Both return the same structure: Map("A|B" -> {items:[...], support:count})
   ========================================================================= */

(function () {
  "use strict";

  var DATA = window.BIDM_DATASETS || { datasets: {} };
  var state = { key: null, minSupPct: 4, minConf: 0.4, algo: "fpgrowth" };
  var last = null;

  /* ------------------------------------------------------------------ utils */
  function keyOf(items) { return items.slice().sort().join("|"); }
  function uniq(arr) { return Array.from(new Set(arr)); }
  function pct(x) { return (x * 100).toFixed(1) + "%"; }
  function num(x, d) { return Number(x).toFixed(d === undefined ? 2 : d); }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  /* -------------------------------------------------------------- datasets */
  function currentDataset() { return DATA.datasets[state.key]; }

  function itemCounts(transactions) {
    var counts = new Map();
    transactions.forEach(function (t) {
      uniq(t).forEach(function (it) { counts.set(it, (counts.get(it) || 0) + 1); });
    });
    return counts;
  }

  /* --------------------------------------------------------------- Apriori */
  function countSupport(transactions, candidate) {
    var sets = transactions.map(function (t) { return new Set(t); });
    var n = 0;
    for (var i = 0; i < sets.length; i++) {
      var ok = true;
      for (var j = 0; j < candidate.length; j++) {
        if (!sets[i].has(candidate[j])) { ok = false; break; }
      }
      if (ok) n++;
    }
    return n;
  }

  function aprioriGen(prevLevel, freq) {
    var out = [];
    var seen = new Set();
    for (var i = 0; i < prevLevel.length; i++) {
      for (var j = i + 1; j < prevLevel.length; j++) {
        var a = prevLevel[i], b = prevLevel[j];
        var samePrefix = true;
        for (var p = 0; p < a.length - 1; p++) {
          if (a[p] !== b[p]) { samePrefix = false; break; }
        }
        if (!samePrefix) continue;
        var cand = a.concat([b[b.length - 1]]).sort();
        var k = keyOf(cand);
        if (seen.has(k)) continue;
        seen.add(k);
        // prune: every (k-1)-subset must be frequent
        var allFreq = true;
        for (var drop = 0; drop < cand.length; drop++) {
          var sub = cand.slice(0, drop).concat(cand.slice(drop + 1));
          if (!freq.has(keyOf(sub))) { allFreq = false; break; }
        }
        if (allFreq) out.push(cand);
      }
    }
    return out;
  }

  function apriori(transactions, minCount, maxK) {
    maxK = maxK || 4;
    var freq = new Map();
    var counts = itemCounts(transactions);
    var level = [];
    counts.forEach(function (c, it) {
      if (c >= minCount) {
        freq.set(keyOf([it]), { items: [it], support: c });
        level.push([it]);
      }
    });
    level.sort();
    var k = 2;
    while (level.length && k <= maxK) {
      var candidates = aprioriGen(level, freq);
      var next = [];
      for (var i = 0; i < candidates.length; i++) {
        var cand = candidates[i];
        var c = countSupport(transactions, cand);
        if (c >= minCount) {
          freq.set(keyOf(cand), { items: cand, support: c });
          next.push(cand);
        }
      }
      next.sort();
      level = next;
      k++;
    }
    return freq;
  }

  /* ------------------------------------------------------------- FP-Growth */
  function buildFPTree(transactions, minCount) {
    var counts = itemCounts(transactions);
    var fList = [];
    counts.forEach(function (c, it) { if (c >= minCount) fList.push([it, c]); });
    fList.sort(function (a, b) { return b[1] - a[1] || (a[0] < b[0] ? -1 : 1); });
    var rank = new Map();
    fList.forEach(function (pair, i) { rank.set(pair[0], i); });

    var root = { item: null, count: 0, children: new Map(), parent: null };
    transactions.forEach(function (t) {
      var items = uniq(t).filter(function (i) { return rank.has(i); })
        .sort(function (a, b) { return rank.get(a) - rank.get(b); });
      var node = root;
      items.forEach(function (it) {
        var child = node.children.get(it);
        if (!child) {
          child = { item: it, count: 0, children: new Map(), parent: node };
          node.children.set(it, child);
        }
        child.count++;
        node = child;
      });
    });
    return root;
  }

  function collectNodes(root) {
    var nodes = [];
    (function walk(n) {
      n.children.forEach(function (ch) { nodes.push(ch); walk(ch); });
    })(root);
    return nodes;
  }

  function mineConditional(prefixItems, nodes, minCount, freq, maxK) {
    var byItem = new Map();
    nodes.forEach(function (n) {
      if (!byItem.has(n.item)) byItem.set(n.item, []);
      byItem.get(n.item).push(n);
    });
    var entries = [];
    byItem.forEach(function (ns, it) {
      var c = ns.reduce(function (s, n) { return s + n.count; }, 0);
      entries.push({ item: it, nodes: ns, count: c });
    });
    entries = entries.filter(function (e) { return e.count >= minCount; });
    entries.sort(function (a, b) { return b.count - a.count || (a.item < b.item ? -1 : 1); });

    entries.forEach(function (entry) {
      var itemset = prefixItems.concat([entry.item]).sort();
      var k = keyOf(itemset);
      if (!freq.has(k)) freq.set(k, { items: itemset, support: entry.count });

      // conditional pattern base: paths from each node up to the root
      var cpb = [];
      entry.nodes.forEach(function (n) {
        var path = [];
        var p = n.parent;
        while (p && p.item !== null) { path.push(p.item); p = p.parent; }
        if (path.length) cpb.push({ path: path, count: n.count });
      });
      if (!cpb.length) return;

      var pathCounts = new Map();
      cpb.forEach(function (rec) {
        uniq(rec.path).forEach(function (it) {
          pathCounts.set(it, (pathCounts.get(it) || 0) + rec.count);
        });
      });
      var keep = [];
      pathCounts.forEach(function (c, it) { if (c >= minCount) keep.push(it); });
      if (!keep.length) return;
      keep.sort(function (a, b) { return pathCounts.get(b) - pathCounts.get(a) || (a < b ? -1 : 1); });
      var order = new Map();
      keep.forEach(function (it, i) { order.set(it, i); });
      var keepSet = new Set(keep);

      var subRoot = { item: null, count: 0, children: new Map(), parent: null };
      cpb.forEach(function (rec) {
        var items = uniq(rec.path).filter(function (i) { return keepSet.has(i); })
          .sort(function (a, b) { return order.get(a) - order.get(b); });
        var node = subRoot;
        items.forEach(function (it) {
          var child = node.children.get(it);
          if (!child) {
            child = { item: it, count: 0, children: new Map(), parent: node };
            node.children.set(it, child);
          }
          child.count += rec.count;
          node = child;
        });
      });
      if (itemset.length >= maxK) return;
      var subNodes = collectNodes(subRoot);
      if (subNodes.length) mineConditional(itemset, subNodes, minCount, freq, maxK);
    });
  }

  function fpgrowth(transactions, minCount, maxK) {
    maxK = maxK || 4;
    var freq = new Map();
    var root = buildFPTree(transactions, minCount);
    var nodes = collectNodes(root);
    if (nodes.length) mineConditional([], nodes, minCount, freq, maxK);
    return freq;
  }

  /* ------------------------------------------- closed / maximal patterns */
  function patternTypes(freq) {
    var entries = [];
    freq.forEach(function (v) { entries.push(v); });
    var sets = entries.map(function (e) { return new Set(e.items); });
    var closed = [], maximal = [];
    for (var i = 0; i < entries.length; i++) {
      var e = entries[i], hasSuperset = false, hasSameSupportSuperset = false;
      for (var j = 0; j < entries.length; j++) {
        if (i === j) continue;
        var o = entries[j];
        if (o.items.length <= e.items.length) continue;
        var isSuperset = true;
        for (var s = 0; s < e.items.length; s++) {
          if (!sets[j].has(e.items[s])) { isSuperset = false; break; }
        }
        if (!isSuperset) continue;
        hasSuperset = true;
        if (o.support === e.support) { hasSameSupportSuperset = true; break; }
      }
      if (!hasSameSupportSuperset) closed.push(e);
      if (!hasSuperset) maximal.push(e);
    }
    return { closed: closed, maximal: maximal };
  }

  /* --------------------------------------------------------------- rules */
  function subsets(items) {
    var out = [];
    var n = items.length;
    for (var mask = 1; mask < (1 << n) - 1; mask++) {
      var ant = [], con = [];
      for (var i = 0; i < n; i++) {
        if (mask & (1 << i)) ant.push(items[i]); else con.push(items[i]);
      }
      out.push([ant, con]);
    }
    return out;
  }

  function buildRules(freq, nTx, minConf) {
    var rules = [];
    var seen = new Set();
    freq.forEach(function (entry) {
      if (entry.items.length < 2) return;
      subsets(entry.items).forEach(function (pair) {
        var ant = pair[0].sort(), con = pair[1].sort();
        var id = keyOf(ant) + "=>" + keyOf(con);
        if (seen.has(id)) return;
        var antEntry = freq.get(keyOf(ant));
        var conEntry = freq.get(keyOf(con));
        if (!antEntry || !conEntry) return;
        var support = entry.support / nTx;
        var confidence = entry.support / antEntry.support;
        if (confidence < minConf) return;
        var lift = confidence / (conEntry.support / nTx);
        seen.add(id);
        rules.push({
          ant: ant, con: con,
          support: support, supCount: entry.support,
          confidence: confidence, lift: lift
        });
      });
    });
    rules.sort(function (a, b) { return b.lift - a.lift || b.confidence - a.confidence; });
    return rules;
  }

  /* ----------------------------------------------------------- rendering */
  function renderKpis(ds, freq, types, rules) {
    var nTx = ds.transactions.length;
    document.getElementById("kTx").textContent = nTx;
    document.getElementById("kItems").textContent = itemCounts(ds.transactions).size;
    document.getElementById("kFreq").textContent = freq.size;
    document.getElementById("kClosed").textContent = types.closed.length;
    document.getElementById("kMax").textContent = types.maximal.length;
    document.getElementById("kRules").textContent = rules.length;
    var avgLift = rules.length
      ? rules.reduce(function (s, r) { return s + r.lift; }, 0) / rules.length : 0;
    document.getElementById("kLift").textContent = rules.length ? num(avgLift) : "-";
    var menu = window.BIDM_DATASETS && window.BIDM_DATASETS.menu ? window.BIDM_DATASETS.menu : [];
    if (menu.length) {
      var price = new Map();
      menu.forEach(function (m) { price.set(m.item, m.price); });
      var total = 0, counted = 0;
      ds.transactions.forEach(function (t) {
        var sum = 0;
        t.forEach(function (i) { sum += price.get(i) || 0; });
        if (sum > 0) { total += sum; counted++; }
      });
      document.getElementById("kTicket").textContent = counted ? Math.round(total / counted) : "-";
      document.getElementById("kTicketS").textContent = counted ? "EGP per order" : "no prices for this dataset";
    } else {
      document.getElementById("kTicket").textContent = "-";
      document.getElementById("kTicketS").textContent = "no price list";
    }

    var pos = rules.filter(function (r) { return r.lift > 1; }).length;
    document.getElementById("kLiftS").textContent = rules.length
      ? pos + " of " + rules.length + " rules above 1" : "no rules at this threshold";
  }

  function renderFreqTable(freq, types) {
    var closedSet = new Set(types.closed.map(function (e) { return keyOf(e.items); }));
    var maxSet = new Set(types.maximal.map(function (e) { return keyOf(e.items); }));
    var rows = [];
    freq.forEach(function (e) { rows.push(e); });
    rows.sort(function (a, b) { return a.items.length - b.items.length || b.support - a.support; });
    var tbody = document.querySelector("#tblFreq tbody");
    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="empty">No itemset meets this minimum support.</td></tr>';
      document.getElementById("freqHint").textContent = "";
      return;
    }
    var shown = rows.slice(0, 300);
    tbody.innerHTML = shown.map(function (e) {
      var k = keyOf(e.items);
      var tags = [];
      if (maxSet.has(k)) tags.push("maximal");
      else if (closedSet.has(k)) tags.push("closed");
      return "<tr><td>" + e.items.map(function (i) {
        return '<span class="tag">' + esc(i) + "</span>";
      }).join("") + "</td>" +
        '<td class="num">' + e.items.length + "</td>" +
        '<td class="num">' + e.support + "</td>" +
        '<td class="num">' + pct(e.support / state.nTx) + "</td>" +
        "<td>" + (tags.length ? tags.join(", ") : "&mdash;") + "</td></tr>";
    }).join("");
    document.getElementById("freqHint").textContent =
      rows.length + " itemsets" + (rows.length > 300 ? " (showing 300)" : "");
  }

  function renderRulesTable(rules) {
    var tbody = document.querySelector("#tblRules tbody");
    if (!rules.length) {
      tbody.innerHTML = '<tr><td colspan="4" class="empty">No rule meets these thresholds. Lower min_conf or min_sup.</td></tr>';
      document.getElementById("rulesHint").textContent = "";
      return;
    }
    tbody.innerHTML = rules.slice(0, 300).map(function (r) {
      var liftCls = r.lift >= 1 ? "lift-pos" : "lift-neg";
      return "<tr><td>" +
        r.ant.map(function (i) { return '<span class="tag">' + esc(i) + "</span>"; }).join("") +
        '<span class="arrow">&rArr;</span>' +
        r.con.map(function (i) { return '<span class="tag">' + esc(i) + "</span>"; }).join("") +
        "</td>" +
        '<td class="num">' + pct(r.support) + "</td>" +
        '<td class="num">' + pct(r.confidence) + "</td>" +
        '<td class="num ' + liftCls + '">' + num(r.lift) + "</td></tr>";
    }).join("");
    document.getElementById("rulesHint").textContent =
      rules.length + " rules" + (rules.length > 300 ? " (showing 300)" : "");
  }

  var plotLayout = {
    paper_bgcolor: "rgba(0,0,0,0)",
    plot_bgcolor: "rgba(0,0,0,0)",
    font: { color: "#c9d5ef", size: 12 },
    margin: { l: 60, r: 20, t: 20, b: 50 },
    showlegend: false
  };

  function renderBubble(rules) {
    var el = document.getElementById("chartBubble");
    if (!rules.length) { emptyChart(el, "No rules at these thresholds"); return; }
    var lifts = rules.map(function (r) { return r.lift; });
    var maxLift = Math.max.apply(null, lifts);
    var minLift = Math.min.apply(null, lifts);
    var span = Math.max(maxLift - minLift, 0.0001);
    var sizes = rules.map(function (r) {
      return 10 + 26 * (r.lift - minLift) / span;
    });
    var labels = rules.map(function (r) {
      return r.ant.join(" + ") + " \u21D2 " + r.con.join(" + ");
    });
    var trace = {
      type: "scatter",
      mode: "markers",
      x: rules.map(function (r) { return r.support * 100; }),
      y: rules.map(function (r) { return r.confidence * 100; }),
      marker: {
        size: sizes,
        color: lifts,
        colorscale: "Viridis",
        showscale: true,
        colorbar: { title: { text: "Lift", side: "top" }, thickness: 12, len: 0.75, tickfont: { color: "#c9d5ef" } },
        line: { color: "rgba(255,255,255,.35)", width: 1 },
        opacity: 0.9
      },
      text: labels,
      customdata: rules.map(function (r) { return [num(r.lift)]; }),
      hovertemplate: "<b>%{text}</b><br>support %{x:.1f}%<br>confidence %{y:.1f}%<br>lift %{customdata[0]}<extra></extra>"
    };
    var layout = Object.assign({}, plotLayout, {
      xaxis: { title: "Support (%)", gridcolor: "rgba(38,50,92,.7)", zeroline: false },
      yaxis: { title: "Confidence (%)", gridcolor: "rgba(38,50,92,.7)", zeroline: false, range: [0, 105] }
    });
    Plotly.react(el, [trace], layout, { displayModeBar: false, responsive: true });
  }

  function emptyChart(el, msg) {
    Plotly.react(el, [], Object.assign({}, plotLayout, {
      xaxis: { visible: false }, yaxis: { visible: false },
      annotations: [{ text: msg, showarrow: false, font: { color: "#9aa8c7", size: 13 } }]
    }), { displayModeBar: false, responsive: true });
  }

  function renderNetwork(rules) {
    var el = document.getElementById("chartNetwork");
    var single = rules.filter(function (r) { return r.ant.length === 1 && r.con.length === 1; });
    if (!single.length) { emptyChart(el, "No single-item rules to draw"); return; }

    var itemSupport = new Map();
    last.freq.forEach(function (e) {
      if (e.items.length === 1) itemSupport.set(e.items[0], e.support / state.nTx);
    });
    var nodes = uniq(single.reduce(function (acc, r) { return acc.concat(r.ant, r.con); }, []));
    nodes.sort();
    var pos = new Map();
    nodes.forEach(function (it, i) {
      var ang = (2 * Math.PI * i) / nodes.length - Math.PI / 2;
      pos.set(it, [Math.cos(ang), Math.sin(ang)]);
    });

    var edgeX = [], edgeY = [], edgeText = [], edgeColor = [];
    single.slice(0, 40).forEach(function (r) {
      var a = pos.get(r.ant[0]), b = pos.get(r.con[0]);
      edgeX.push(a[0], b[0], null);
      edgeY.push(a[1], b[1], null);
      edgeText.push(num(r.lift), num(r.lift), "");
      edgeColor.push(r.lift >= 1 ? "rgba(34,201,163,.55)" : "rgba(255,107,107,.5)");
    });

    var edgeTrace = {
      type: "scatter", mode: "lines",
      x: edgeX, y: edgeY,
      line: { color: "rgba(79,140,255,.35)", width: 1.4 },
      text: edgeText,
      hoverinfo: "text",
      hovertemplate: "lift %{text}<extra></extra>"
    };
    var nodeTrace = {
      type: "scatter", mode: "markers+text",
      x: nodes.map(function (n) { return pos.get(n)[0]; }),
      y: nodes.map(function (n) { return pos.get(n)[1]; }),
      text: nodes,
      textposition: nodes.map(function (n) {
        var p = pos.get(n);
        if (Math.abs(p[1]) > 0.75) return p[1] > 0 ? "top center" : "bottom center";
        return p[0] > 0 ? "middle right" : "middle left";
      }),
      textfont: { size: 10, color: "#dfe8ff" },
      marker: {
        size: nodes.map(function (n) { return 12 + 26 * (itemSupport.get(n) || 0); }),
        color: nodes.map(function (n) { return (itemSupport.get(n) || 0) * 100; }),
        colorscale: "Blues", cmin: 0, cmax: 100,
        line: { color: "rgba(255,255,255,.5)", width: 1 }
      },
      customdata: nodes.map(function (n) { return pct(itemSupport.get(n) || 0); }),
      hovertemplate: "<b>%{text}</b><br>item support %{customdata}<extra></extra>"
    };
    var layout = Object.assign({}, plotLayout, {
      xaxis: { visible: false, range: [-1.5, 1.5] },
      yaxis: { visible: false, range: [-1.5, 1.5], scaleanchor: "x", scaleratio: 1 },
      hovermode: "closest",
      margin: { l: 10, r: 10, t: 10, b: 10 }
    });
    Plotly.react(el, [edgeTrace, nodeTrace], layout, { displayModeBar: false, responsive: true });
  }

  function renderSankey(rules) {
    var el = document.getElementById("chartSankey");
    var single = rules.filter(function (r) { return r.ant.length === 1 && r.con.length === 1; });
    if (!single.length) { emptyChart(el, "No single-item rules to draw"); return; }

    // one flow per item pair, in the stronger direction, so the diagram stays readable
    var flows = new Map();
    single.forEach(function (r) {
      var pair = [r.ant[0], r.con[0]].sort().join("\u0000");
      var cur = flows.get(pair);
      if (!cur || r.confidence > cur.confidence) {
        flows.set(pair, {
          from: r.ant[0], to: r.con[0],
          support: r.support, lift: r.lift, confidence: r.confidence
        });
      }
    });
    var list = [];
    flows.forEach(function (f) { list.push(f); });
    list.sort(function (a, b) { return b.support - a.support || b.lift - a.lift; });
    list = list.slice(0, 12);

    var labels = [], index = new Map();
    function id(label) {
      if (!index.has(label)) { index.set(label, labels.length); labels.push(label); }
      return index.get(label);
    }
    list.forEach(function (f) { id(f.from); id(f.to); });

    var trace = {
      type: "sankey",
      orientation: "h",
      arrangement: "snap",
      node: {
        label: labels,
        pad: 22, thickness: 18,
        color: "rgba(79,140,255,.8)",
        line: { color: "rgba(255,255,255,.35)", width: 0.5 },
        font: { color: "#dfe8ff", size: 10.5 }
      },
      link: {
        source: list.map(function (f) { return index.get(f.from); }),
        target: list.map(function (f) { return index.get(f.to); }),
        value: list.map(function (f) { return Number((f.support * 100).toFixed(2)); }),
        color: list.map(function (f) {
          return f.lift >= 1 ? "rgba(34,201,163,.42)" : "rgba(255,107,107,.4)";
        })
      },
      hoverlabel: { bgcolor: "#151f3d", font: { color: "#e8edf9" } }
    };
    var layout = Object.assign({}, plotLayout, {
      margin: { l: 8, r: 8, t: 8, b: 8 },
      font: { color: "#c9d5ef", size: 10.5 }
    });
    Plotly.react(el, [trace], layout, { displayModeBar: false, responsive: true });
  }

  /* ------------------------------------------------------------- recompute */
  function recompute() {
    var ds = currentDataset();
    if (!ds) return;
    var nTx = ds.transactions.length;
    state.nTx = nTx;
    var minCount = Math.max(1, Math.round((state.minSupPct / 100) * nTx));

    var t0 = performance.now();
    var freqApriori = apriori(ds.transactions, minCount, 4);
    var t1 = performance.now();
    var freqFp = fpgrowth(ds.transactions, minCount, 4);
    var t2 = performance.now();

    var freq = state.algo === "apriori" ? freqApriori : freqFp;
    var types = patternTypes(freq);
    var rules = buildRules(freq, nTx, state.minConf);
    last = { ds: ds, freq: freq, types: types, rules: rules };

    renderKpis(ds, freq, types, rules);
    renderFreqTable(freq, types);
    renderRulesTable(rules);
    renderBubble(rules);
    renderNetwork(rules);
    renderSankey(rules);

    document.getElementById("timingHint").textContent =
      "Apriori: " + freqApriori.size + " itemsets in " + (t1 - t0).toFixed(1) + " ms \u00B7 " +
      "FP-Growth: " + freqFp.size + " itemsets in " + (t2 - t1).toFixed(1) + " ms \u00B7 " +
      "min_sup = " + minCount + "/" + nTx + " (" + pct(minCount / nTx) + ")";

    document.getElementById("datasetNote").textContent =
      ds.description + " (" + nTx + " transactions, " + itemCounts(ds.transactions).size + " distinct items)";
    document.getElementById("status").textContent =
      "Computed in browser at " + new Date().toLocaleTimeString() + " \u00B7 min_sup " + pct(minCount / nTx) +
      " \u00B7 min_conf " + pct(state.minConf);
  }

  function renderMenu() {
    var grid = document.getElementById("menuGrid");
    var menu = (window.BIDM_DATASETS && window.BIDM_DATASETS.menu) || [];
    if (!grid || !menu.length) { if (grid) grid.style.display = "none"; return; }
    var order = [];
    var byCat = new Map();
    menu.forEach(function (m) {
      if (!byCat.has(m.category)) { byCat.set(m.category, []); order.push(m.category); }
      byCat.get(m.category).push(m);
    });
    grid.innerHTML = order.map(function (cat) {
      var rows = byCat.get(cat).map(function (m) {
        return '<div class="menu-item"><span title="' + esc(m.menu_name) + '">' + esc(m.item) +
          '</span><span class="price">' + m.price + '</span></div>';
      }).join("");
      return '<div class="menu-cat"><h3>' + esc(cat) + "</h3>" + rows + "</div>";
    }).join("");
  }

  /* ------------------------------------------------------------------ wiring */
  function init() {
    var select = document.getElementById("dataset");
    var keys = Object.keys(DATA.datasets);
    if (!keys.length) {
      document.getElementById("status").textContent = "Dataset file failed to load.";
      return;
    }
    keys.forEach(function (k) {
      var opt = document.createElement("option");
      opt.value = k;
      opt.textContent = DATA.datasets[k].name;
      select.appendChild(opt);
    });
    state.key = keys[0];

    select.addEventListener("change", function () { state.key = select.value; recompute(); });

    var sup = document.getElementById("minsup");
    sup.addEventListener("input", function () {
      state.minSupPct = Number(sup.value);
      renderMenu();
    document.getElementById("minsupVal").textContent = state.minSupPct + "%";
      recompute();
    });

    var conf = document.getElementById("minconf");
    conf.addEventListener("input", function () {
      state.minConf = Number(conf.value) / 100;
      document.getElementById("minconfVal").textContent = conf.value + "%";
      recompute();
    });

    var seg = document.getElementById("algoSeg");
    seg.addEventListener("click", function (ev) {
      var btn = ev.target.closest("button[data-algo]");
      if (!btn) return;
      state.algo = btn.getAttribute("data-algo");
      Array.prototype.forEach.call(seg.querySelectorAll("button"), function (b) {
        b.classList.toggle("on", b === btn);
      });
      document.getElementById("badgeAlgo").textContent =
        state.algo === "apriori" ? "Apriori" : "FP-Growth";
      recompute();
    });

    renderMenu();
    document.getElementById("minsupVal").textContent = state.minSupPct + "%";
    document.getElementById("minconfVal").textContent = Math.round(state.minConf * 100) + "%";
    recompute();
  }

  // exposed for the automated check in tests/ and for the console
  window.BIDM = {
    apriori: apriori, fpgrowth: fpgrowth, buildRules: buildRules, patternTypes: patternTypes,
    state: state, recompute: recompute, last: function () { return last; }
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
