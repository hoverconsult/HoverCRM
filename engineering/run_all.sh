#!/usr/bin/env bash
# Rebuild everything from the historical v1 workbook. Usage: bash engineering/run_all.sh
# Needs the private supplier costs at engineering/private/supplier_costs.csv (gitignored; owner copy in the
# project files under pricing/private/). The full costed build goes to engineering/private/out; only the
# cost-free part is published to engineering/out (this repository is public).
set -euo pipefail
cd "$(dirname "$0")/.."
V1=engineering/source/Hover_Consult_168_Package_BoQ_Approved_v1_HISTORICAL.xlsx
PRIV=engineering/private/out
test -f engineering/private/supplier_costs.csv || { echo "missing engineering/private/supplier_costs.csv" >&2; exit 1; }
mkdir -p "$PRIV"
python3 engineering/build_catalogue.py "$V1" engineering/catalogue
python3 engineering/regenerate.py "$V1" "$PRIV"
python3 engineering/schematic_v2.py "$PRIV" --customer customer-app/schematics/v2
python3 engineering/build_reports.py "$PRIV"
python3 engineering/build_workbook.py "$PRIV" "$(sha256sum "$V1" | cut -d' ' -f1)"
python3 tests/engineering_test.py
python3 engineering/publish_public.py "$PRIV" engineering/out
python3 engineering/export_rec_config.py apps-script/RecommendationConfig.gs
python3 engineering/export_price_config.py apps-script/PackagePriceConfig.gs
python3 tools/build_customer_packages_v2.py engineering customer-app/data
node tests/recommendation.test.js
