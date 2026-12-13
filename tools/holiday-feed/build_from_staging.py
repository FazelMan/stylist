"""Holiday staging DB (read-only copy, 2026-11-12) → Google Merchant JSON feed + category map."""
import csv, json, sys, urllib.parse
from collections import defaultdict
D = sys.argv[1]
csv.field_size_limit(10**8)
def rows(n): return list(csv.DictReader(open(f"{D}/{n}", newline="").read().replace("\r", " ").splitlines(), delimiter="\t", quoting=csv.QUOTE_NONE))
UP = "https://www.holiday-tricot.com/wp-content/uploads/"
att = {r["post_id"]: r["meta_value"] for r in rows("attachments.tsv")}
terms = {(r["taxonomy"], urllib.parse.unquote(r["slug"])): r["name"] for r in rows("terms.tsv")}
# Holiday category → platform leaf, most specific first.
CATS = [
 ("شلوارک زنانه","bottom.shorts"),("شلوارک مردانه","bottom.shorts"),("شلوار زنانه","bottom.trousers"),
 ("شلوار مردانه","bottom.trousers"),("لگ","bottom.trousers"),("دامن","bottom.skirt"),("شومیز","top.shirt"),
 ("تونیک زنانه","top.blouse"),("بلوز زنانه","top.blouse"),("بلوز مردانه","top.tshirt"),("تیشرت زنانه","top.tshirt"),
 ("تیشرت مردانه","top.tshirt"),("پولوشرت مردانه","top.tshirt"),("تاپ زنانه","top.tshirt"),("تاپ","top.tshirt"),
 ("نیم تنه و کراپ","top.crop"),("هودی زنانه","top.sweatshirt"),("هودی مردانه","top.sweatshirt"),
 ("سویشرت زنانه","top.sweatshirt"),("سویشرت مردانه","top.sweatshirt"),("مانتو","outer.manteau"),
 ("کاپشن","outer.jacket"),("محصولات ست","set.full"),
]
def url(path): return UP + urllib.parse.quote(path) if path else None
var = defaultdict(list)
for v in rows("variations.tsv"): var[v["post_parent"]].append(v)
items, maps, skipped = [], {}, defaultdict(int)
for p in rows("parents.tsv"):
    cats = p["cats"].split("|")
    hit = next(((c, leaf) for c, leaf in CATS if c in cats), None)
    if not hit: skipped["no category"] += 1; continue
    cat, leaf = hit; maps[cat] = leaf
    text = " ".join(cats) + " " + p["post_title"]
    gender = "female" if "زنانه" in text else ("male" if "مردانه" in text else None)
    if gender is None: skipped["no gender"] += 1; continue
    gallery = [url(att.get(g)) for g in (p["gallery"] or "").split(",") if att.get(g)]
    main = url(p["thumb"])
    if not main: skipped["no image"] += 1; continue
    base = {"item_group_id": p["ID"], "title": p["post_title"], "description": p["excerpt"] or p["post_title"],
            "link": f"https://www.holiday-tricot.com/?p={p['ID']}", "brand": "Holiday", "gender": gender,
            "age_group": "adult", "product_type": cat}
    vs = var.get(p["ID"], [])
    if not vs:  # simple product
        items.append({**base, "id": p["ID"], "image_link": main, "additional_image_link": gallery[:2],
                      "price": f"{p['regular'] or p['price']} IRT", **({"sale_price": f"{p['sale']} IRT"} if p["sale"] else {}),
                      "availability": "in_stock"})
        continue
    seen_color_img = {}
    for v in vs:
        a = dict(kv.split("=", 1) for kv in (v["attrs"] or "").split("|") if "=" in kv)
        def term(tax):
            raw = urllib.parse.unquote(a.get(f"attribute_{tax}", ""))
            return terms.get((tax, raw), raw) or None
        color, size = term("pa_color"), term("pa_size")
        if not (v["regular"] or v["price"]): continue
        img = url(v["img"]) or main
        items.append({**base, "id": v["ID"], "image_link": img,
                      "additional_image_link": [main] + gallery[:1] if img != main else gallery[:2],
                      "price": f"{v['regular'] or v['price']} IRT",
                      **({"sale_price": f"{v['sale']} IRT"} if v["sale"] else {}),
                      "availability": "in_stock" if v["stock"] == "instock" else "out_of_stock",
                      **({"color": color} if color else {}), **({"size": size.upper() if len(size) <= 4 else size} if size else {}),
                      **({"gtin": None} if False else {})})
groups = {i["item_group_id"] for i in items}
json.dump(items, open(f"{D}/holiday-feed.json", "w"), ensure_ascii=False)
json.dump(maps, open(f"{D}/holiday-categories.json", "w"), ensure_ascii=False, indent=1)
print("items", len(items), "products", len(groups), "skipped", dict(skipped))
print(maps)
