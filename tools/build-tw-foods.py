#!/usr/bin/env python3
"""把衛福部食藥署「食品營養成分資料集」（政府資料開放授權條款第 1 版）縮成 App 的食物庫安裝包 data/tw-foods.json。
用法：python3 -I tools/build-tw-foods.py <解壓後的 20_x.json> [輸出路徑]
下載：https://data.fda.gov.tw/data/opendata/export/20/json（ZIP，約 4.5 MB；每 3 個月更新）
每列：[名稱, 俗名, 分類編號, 狀態, 熱量kcal, 蛋白質g, 碳水g, 脂肪g, 纖維g, 一單位幾克(0=沒有)]，全部是每 100 克的量。"""
import json, sys, re, datetime

src = sys.argv[1]
out = sys.argv[2] if len(sys.argv) > 2 else 'data/tw-foods.json'
data = json.load(open(src, encoding='utf-8-sig'))
KEY = {'熱量': 'kcal', '粗蛋白': 'protein', '總碳水化合物': 'carb', '粗脂肪': 'fat', '膳食纖維': 'fiber'}

def num(v):
    try: return float(str(v).strip() or 0)
    except ValueError: return 0.0

foods, order = {}, []
for r in data:
    k = r['整合編號']
    if k not in foods:
        desc = r.get('內容物描述') or ''
        m = re.search(r'樣品狀態:([^;(（]+)', desc)
        foods[k] = {'name': r['樣品名稱'].strip(), 'alias': (r.get('俗名') or '').strip(), 'cat': r['食品分類'].strip(),
                    'state': (m.group(1).split(',')[0].strip() if m else '')[:6], 'unit': num(str(r.get('每單位重') or '').replace('克', ''))}
        order.append(k)
    if r['分析項'] in KEY:
        foods[k][KEY[r['分析項']]] = num(r['每100克含量'])

cats = sorted({f['cat'] for f in foods.values()})
r1 = lambda x: round(x, 1)
rows = []
for k in order:
    f = foods[k]
    alias = ','.join(a for a in f['alias'].split(',') if a and a != f['name'])[:40]
    rows.append([f['name'], alias, cats.index(f['cat']), f['state'], round(f.get('kcal', 0)),
                 r1(f.get('protein', 0)), r1(f.get('carb', 0)), r1(f.get('fat', 0)), r1(f.get('fiber', 0)), round(f['unit'])])

pack = {'id': 'tw-fda', 'version': datetime.date.today().isoformat(),
        'source': '衛生福利部食品藥物管理署「食品營養成分資料集」', 'license': '政府資料開放授權條款－第1版',
        'url': 'https://data.gov.tw/dataset/8543', 'cats': cats,
        'cols': ['name', 'alias', 'cat', 'state', 'kcal', 'protein', 'carb', 'fat', 'fiber', 'unitGrams'], 'rows': rows}
with open(out, 'w', encoding='utf-8') as fp:
    fp.write(json.dumps({k: v for k, v in pack.items() if k != 'rows'}, ensure_ascii=False)[:-1] + ',"rows":[\n')
    fp.write(',\n'.join(json.dumps(x, ensure_ascii=False) for x in rows))
    fp.write('\n]}\n')
print(len(rows), 'foods →', out)
