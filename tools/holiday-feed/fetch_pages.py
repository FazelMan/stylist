"""Read-only: one GET per product page of holiday-tricot.com, 1.5 s apart; keeps only the
variations JSON, price meta and stock flags per product (pages.jsonl)."""
import html, json, re, sys, time, urllib.request
from pathlib import Path
S = Path(sys.argv[1]); feed = json.load(open(S / "hfeed/holiday-feed.json"))
ids = sorted({i["item_group_id"] for i in feed}, key=int)
out = S / "hpages/pages.jsonl"; done = set()
if out.exists():
    done = {json.loads(l)["id"] for l in open(out)}
with open(out, "a") as f:
    for pid in ids:
        if pid in done: continue
        url = f"https://www.holiday-tricot.com/?p={pid}"
        rec = {"id": pid}
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (catalog price check)"})
            with urllib.request.urlopen(req, timeout=30) as r:
                t = r.read().decode("utf-8", "replace"); rec["status"] = r.status; rec["final"] = r.url
        except urllib.error.HTTPError as e:
            rec["status"] = e.code; t = ""
        except Exception as e:
            rec["status"] = "ERR:" + type(e).__name__; t = ""
        m = re.search(r'data-product_variations="([^"]*)"', t)
        if m:
            v = html.unescape(m.group(1))
            rec["variations"] = json.loads(v) if v != "false" else "AJAX"
        rec["is_product"] = 'class="product_title' in t or "single-product" in t
        rec["out_of_stock"] = bool(re.search(r'<p class="stock out-of-stock', t))
        pm = re.search(r'<meta property="product:price:amount" content="([^"]+)"', t)
        if pm: rec["meta_price"] = pm.group(1)
        sp = re.search(r'<p class="price">(.*?)</p>', t, re.S)
        if sp: rec["price_html"] = re.sub(r"<[^>]+>", " ", sp.group(1))[:300]
        f.write(json.dumps(rec, ensure_ascii=False) + "\n"); f.flush()
        time.sleep(1.5)
print("done", len(ids))
