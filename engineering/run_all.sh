#!/usr/bin/env bash
# Rebuild everything from the historical v1 workbook. Usage: bash engineering/run_all.sh
set -euo pipefail
cd "$(dirname "$0")/.."
V1=engineering/source/Hover_Consult_168_Package_BoQ_Approved_v1_HISTORICAL.xlsx
python3 engineering/build_catalogue.py "$V1" engineering/catalogue
python3 engineering/regenerate.py "$V1" engineering/out
python3 engineering/schematic_v2.py engineering/out --customer customer-app/schematics/v2
python3 engineering/build_reports.py engineering/out
python3 engineering/build_workbook.py engineering/out "$(sha256sum "$V1" | cut -d' ' -f1)"
python3 engineering/export_rec_config.py apps-script/RecommendationConfig.gs
python3 engineering/export_price_config.py apps-script/PackagePriceConfig.gs
python3 tools/build_customer_packages_v2.py engineering customer-app/data
python3 tests/engineering_test.py
node tests/recommendation.test.js
