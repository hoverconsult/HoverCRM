#!/usr/bin/env python3
"""Copy the cost-free part of a private engineering build into the public engineering/out.
The repository is public: supplier costs, cost-derived margins and the costed workbook stay in engineering/private/out
(gitignored; owner copy in the project files under pricing/private/).
usage: python3 engineering/publish_public.py <private_out> <public_out>
"""
import csv
import json
import os
import shutil
import sys

SRC, DST = sys.argv[1], sys.argv[2]
DROP = {'procurement_ref_ghs', 'procurement_ref_id', 'hardware_cost_coverage_pct', 'covered_hw_procurement_ref_ghs',
        'covered_hw_indicative_gm_pct', 'orig_covered_hw_indicative_gm_pct', 'min_markup_on_cost', 'commercial_flags'}
CSV = ['boq_v2.csv', 'packages_v2.csv', 'feasibility_findings_v2.csv', 'packages_requiring_larger_inverter.csv']
PRIVATE_ONLY = ['commercial_exceptions.csv', 'owner_questions.csv', 'missing_data.csv', 'test_results.txt']

os.makedirs(DST, exist_ok=True)
for f in CSV:
    with open(os.path.join(SRC, f), newline='', encoding='utf-8') as fh:
        r = csv.DictReader(fh); cols = [c for c in r.fieldnames if c not in DROP]; rows = list(r)
    with open(os.path.join(DST, f), 'w', newline='', encoding='utf-8') as fh:
        w = csv.DictWriter(fh, fieldnames=cols, extrasaction='ignore'); w.writeheader(); w.writerows(rows)
j = json.load(open(os.path.join(SRC, 'packages_v2.json'), encoding='utf-8'))
def strip(o):
    if isinstance(o, dict):
        return {k: strip(v) for k, v in o.items() if k not in DROP}
    if isinstance(o, list):
        return [strip(v) for v in o]
    return o
json.dump(strip(j), open(os.path.join(DST, 'packages_v2.json'), 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
if os.path.isdir(os.path.join(DST, 'schematics')):
    shutil.rmtree(os.path.join(DST, 'schematics'))
shutil.copytree(os.path.join(SRC, 'schematics'), os.path.join(DST, 'schematics'))
for f in PRIVATE_ONLY + [x for x in os.listdir(DST) if x.endswith('.xlsx')]:
    if os.path.exists(os.path.join(DST, f)):
        os.remove(os.path.join(DST, f))
print('public out:', sorted(os.listdir(DST)))
