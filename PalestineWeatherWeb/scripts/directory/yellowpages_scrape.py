"""Polite one-time import of Yellow Pages Palestine listing pages (with the owner's permission).

Usage: python3 -I scrape.py OUT_DIR
Writes OUT_DIR/pages/<n>.jsonl, one company per line; resumable.
"""
import html, json, os, re, sys, time, urllib.request

OUT = sys.argv[1]
os.makedirs(f"{OUT}/pages", exist_ok=True)
UA = "Mozilla/5.0 (PalestineWeather directory import; authorised by yellowpages.com.ps)"
BASE = "https://yellowpages.com.ps/companies?page="


def text(s):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", s))).strip()


def parse(page):
    out = []
    for card in page.split('<div class="strip_all_tour_list')[1:]:
        m = re.search(r'<h3><a href="https://yellowpages\.com\.ps/companies/(\d+)[^"]*">(.*?)</a></h3>', card, re.S)
        if not m:
            continue
        cats = [(int(a), text(b)) for a, b in re.findall(r'companies\?category=(\d+)">(.*?)</a>', card, re.S)]
        ps = re.findall(r'<p class="p12">(.*?)</p>', card, re.S)
        desc = text(ps[1]) if len(ps) > 1 else None
        info = {}
        for label, val in re.findall(r'<h4>(.*?)</h4>(.*?)</div>', card, re.S):
            info.setdefault(text(label), []).append(text(val))
        h6s = [text(h) for h in re.findall(r"<h6[^>]*>(.*?)</h6>", card, re.S)]
        logo = re.search(r'src="(/images/companies/logos/[^"?]+)', card)
        out.append({
            "yp_id": int(m.group(1)), "name": text(m.group(2)), "categories": cats, "desc": desc or None,
            "info": info, "area": next((h for h in h6s if "," in h), None), "labels": [h for h in h6s if "," not in h],
            "logo": None if not logo or "default" in logo.group(1) else "https://yellowpages.com.ps" + logo.group(1),
        })
    return out


def fetch(n):
    for attempt in range(4):
        try:
            req = urllib.request.Request(BASE + str(n), headers={"User-Agent": UA, "Accept-Language": "ar"})
            with urllib.request.urlopen(req, timeout=40) as r:
                return r.read().decode("utf8", "replace")
        except Exception as e:  # noqa: BLE001
            print(f"page {n} attempt {attempt}: {e}", flush=True)
            time.sleep(10 * (attempt + 1))
    return None


empty = 0
n = 1
while empty < 3:
    path = f"{OUT}/pages/{n}.jsonl"
    if os.path.exists(path):
        n += 1
        empty = 0
        continue
    body = fetch(n)
    if body is None:
        print(f"giving up on page {n}", flush=True)
        n += 1
        continue
    rows = [r for r in parse(body) if r["yp_id"] != 13190 or n == 1]
    if len(rows) <= 1:
        empty += 1
    else:
        empty = 0
    with open(path, "w", encoding="utf8") as f:
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    if n % 50 == 0:
        print(f"page {n} done", flush=True)
    n += 1
    time.sleep(1.5)
print("FINISHED at page", n, flush=True)
