# Checkout, stock flags and policy pages: setup

## What changed
- **Checkout page** (`/solarmallgh/pay/<token>`): order lines, one "Total to pay", one gold **Pay GHS X with Paystack** button. Bank transfer / MoMo and "Already paid on Paystack?" are folded away. Invoices with a deposit also offer "Pay only the deposit".
- **Stock flags** (Solar Mall components): Out of stock (Add button disabled), Low stock, On order (with lead time), In stock. Source: approved, fresh supplier stock (Supplier_Stock, confirmed within `staleDays`). No data = no badge and the item can still be ordered. The server refuses component orders that contain a sold-out item.
- **hoverconsult.com**: `/privacy/` and `/cookies/` pages (source in `legal/`), links in every footer, cookie notice on every page, "Shop" removed from the menu (SolarMallGH is the shop). `/shop.html` and `/shop` redirect to `/solarmallgh/products`.

## Owner steps
1. **Apps Script**: paste the updated `CustomerPortal.gs`, `Payments.gs`, `Suppliers.gs` and `PackagePrices.gs` from `apps-script/`, save, then Deploy > Manage deployments > edit > New version (same /exec URL). Until then the checkout shows the order description instead of item lines and no stock badges appear; nothing breaks.
2. **Paystack**:
   - Best: set Script Property `PAYSTACK_SECRET_KEY` (live secret key) and switch Payment settings to API mode. The button then opens Paystack checkout with the exact amount; payments are confirmed automatically.
   - Without the key the button opens the Paystack payment page with the amount pre-filled (`?amount=`). The configured page `paystack.shop/pay/hoverconsult-pay` returned **404 Page Not Found** on 16 Dec 2026: check the page is published and the slug is right in the Payments settings.
3. **Stock**: suppliers keep stock current through their portal; approve submissions (or turn on auto-apply for stock-only updates). Stock older than `staleDays` (default 7) stops showing.
4. **Policies**: have the privacy and cookie policy reviewed by your legal adviser; edit `legal/*.body.html` and `LEGAL_EFFECTIVE` in `tools/vercel-build.mjs`.
