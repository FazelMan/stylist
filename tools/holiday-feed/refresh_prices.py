"""Fresh prices and stock from the live product pages onto the staging feed (same ids, same
image URLs, so no photo is downloaded again)."""
import csv, json, sys, urllib.parse
from collections import defaultdict
S = sys.argv[1]
old = json.load(open(f"{S}/hfeed/holiday-feed.json"))
pages = {json.loads(l)["id"]: json.loads(l) for l in open(f"{S}/hpages/pages.jsonl")}
terms = {}
for line in open(f"{S}/hfeed/terms.tsv").read().splitlines()[1:]:
    tax, slug, name = (line.split("\t") + ["", "", ""])[:3]
    terms[(tax, urllib.parse.unquote(slug))] = name
by = defaultdict(list)
for i in old: by[i["item_group_id"]].append(i)
out, stats = [], defaultdict(int)
def name(tax, raw):
    raw = urllib.parse.unquote(raw or "")
    return terms.get((tax, raw)) or raw.replace("-", " ") or None
for gid, items in by.items():
    base = {k: v for k, v in items[0].items() if k not in ("id", "image_link", "additional_image_link", "price", "sale_price", "availability", "color", "size")}
    allowed = list(dict.fromkeys(i["image_link"] for i in items))
    extra = items[0]["additional_image_link"]
    prev = {i["id"]: i for i in items}
    page = pages.get(gid)
    vs = page.get("variations") if page else None
    if not isinstance(vs, list):
        stats["kept staging"] += 1; out.extend(items); continue
    live = [v for v in vs if v.get("is_in_stock")]
    if not live:
        stats["out of stock now"] += 1
        for i in items: out.append({**i, "availability": "out_of_stock"})
        continue
    stats["live"] += 1
    first = True
    for v in live:
        vid = str(v["variation_id"]); p = prev.get(vid)
        reg, cur = int(v["display_regular_price"]), int(v["display_price"])
        a = v.get("attributes", {})
        color = name("pa_color", a.get("attribute_pa_color")) or (p or {}).get("color")
        size = name("pa_size", a.get("attribute_pa_size")) or (p or {}).get("size")
        img = (p or {}).get("image_link")
        src = (v.get("image") or {}).get("full_src")
        if not img: img = src if src in allowed else allowed[0]
        if not p: stats["new variation"] += 1
        out.append({**base, "id": vid, "image_link": img, "additional_image_link": extra if first else [],
                    "price": f"{reg} IRT", **({"sale_price": f"{cur} IRT"} if cur < reg else {}),
                    "availability": "in_stock",
                    **({"color": color} if color else {}),
                    **({"size": size.upper() if len(size) <= 4 else size} if size else {})})
        first = False
json.dump(out, open(f"{S}/hfeed/holiday-feed-live.json", "w"), ensure_ascii=False)
print(len(out), "items", dict(stats))
oldp = {i["id"]: i for i in old}
ch = [(i["title"], oldp[i["id"]].get("sale_price", oldp[i["id"]]["price"]), i.get("sale_price", i["price"])) for i in out if i["id"] in oldp and i["availability"] == "in_stock" and (i.get("sale_price", i["price"]) != oldp[i["id"]].get("sale_price", oldp[i["id"]]["price"]))]
print("variants with a new price:", len(ch), ch[:5])
