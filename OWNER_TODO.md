# OWNER_TODO.md

This file lists everything needed from the owner before the Kebay Autoposter can go live.

## Part 1: Set feature statuses in config/kebay_facts.yaml

Every fact in `config/kebay_facts.yaml` has a `status` field: `live`, `coming`, or `unconfirmed`.
Please set each to `live` when you confirm it works in the Kebay app, `coming` if it is planned, or leave as `unconfirmed` if unsure.
**Treat everything as unconfirmed until you confirm it works.**

### Feature list (set each status)

- [ ] `three_sides` — Kebay is a three-sided waste management marketplace: households, waste collectors, and recycling companies. (status: unconfirmed)
- [ ] `tagline` — Kebay's tagline is "let's recycle". (status: unconfirmed)
- [ ] `council_side` — Verified councils can post town cleanliness and announcement content. (status: unconfirmed)
- [ ] `launch_plan` — Kebay launches all three sides at once in one neighborhood, starting in Bamenda, then Yaoundé and Douala. (status: unconfirmed)
- [ ] `household_signup` — Households sign up themselves in the app. (status: unconfirmed)
- [ ] `household_post_waste` — Households can post their waste, for example from a photo. (status: unconfirmed)
- [ ] `household_request_collector` — Households can request a waste collector. (status: unconfirmed)
- [ ] `household_find_buyer` — Households can look for a buyer for their waste. (status: unconfirmed)
- [ ] `household_recycled_products` — Households can see recycled products for sale. (status: unconfirmed)
- [ ] `collector_signup` — Waste collectors sign up themselves in the app. (status: unconfirmed)
- [ ] `collector_respond` — Waste collectors can respond to collection requests. (status: unconfirmed)
- [ ] `collector_see_demand` — Waste collectors can see which waste types and quantities recycling companies want. (status: unconfirmed)
- [ ] `collector_recycled_products` — Waste collectors can see recycled products for sale. (status: unconfirmed)
- [ ] `recycler_verified` — Recycling companies have verified accounts created by Kebay. (status: unconfirmed)
- [ ] `recycler_request_waste` — Recycling companies can request waste by type and quantity, visible only to collectors. (status: unconfirmed)
- [ ] `recycler_sell_products` — Recycling companies can sell finished recycled products. (status: unconfirmed)
- [ ] `council_verified` — Councils have verified accounts created by Kebay. (status: unconfirmed)
- [ ] `council_posts` — Councils can post town cleanliness and announcement content. (status: unconfirmed)
- [ ] `social_posts` — Users can create a social-style post from a photo, tagged "Find a buyer" or "Request a waste collector". Available to all roles. (status: unconfirmed)
- [ ] `ai_classification` — Kebay classifies waste from a smartphone photo using AI. (status: unconfirmed)
- [ ] `proximity` — Google Maps proximity matching helps find the nearest collector or buyer. (status: unconfirmed)
- [ ] `payments` — Payments are supported via MTN MoMo and Orange Money. (status: unconfirmed)
- [ ] `green_credits` — Users earn Green Credits as rewards for recycling. (status: unconfirmed)
- [ ] `chat_ratings` — The app includes chat, ratings, order status, and verification badges. (status: unconfirmed)
- [ ] `waste_types` — Common waste types include plastic, organic, metal, glass, and e-waste. (status: unconfirmed)
- [ ] `demo_link` — A demo is available at https://expo.dev/accounts/kebay/projects/kebay. (status: unconfirmed)

### Coming soon features (planned, do not mention until confirmed)

- [ ] `escrow_coming` — Escrow payments. (status: coming)
- [ ] `disputes_coming` — Dispute resolution. (status: coming)
- [ ] `offline_coming` — Offline use. (status: coming)
- [ ] `referrals_coming` — Referral rewards. (status: coming)
- [ ] `extra_languages_coming` — Extra languages inside the app. (status: coming)

## Part 2: Meta / Facebook setup

- [ ] Create a Meta Developer app at https://developers.facebook.com/apps/
- [ ] Add "Facebook Login for Business" product
- [ ] Set Valid OAuth Redirect URIs to `http://127.0.0.1:4010/auth/facebook/callback`
- [ ] Create a Facebook Page for Kebay
- [ ] Add META_APP_ID and META_APP_SECRET to .env
- [ ] Run OAuth flow: `npm run dev` then visit http://127.0.0.1:4010/auth/facebook/login
- [ ] Verify connection via dashboard health check

## Exact steps to connect your Facebook Page

Follow these exact steps on Windows. Keep DRY_RUN=true.

1. Create a Facebook Page for Kebay (if you do not have one). Make yourself an admin.
2. Create a Meta Developer app at https://developers.facebook.com/apps/ and note the App ID and App Secret.
3. In the app dashboard, add the "Facebook Login for Business" product.
4. Set Valid OAuth Redirect URIs to `http://127.0.0.1:4010/auth/facebook/callback`.
5. Add to your `.env` (do not commit):
   - `META_APP_ID=<your app id>`
   - `META_APP_SECRET=<your app secret>`
   - `META_REDIRECT_URI=http://127.0.0.1:4010/auth/facebook/callback`
   - `TOKEN_ENCRYPTION_KEY=<32-byte hex>` (generate with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`)
6. Start the dashboard: `npm run dev`
7. Open http://127.0.0.1:4010/auth/facebook/login in your browser.
8. Log in as the Page admin and grant permissions (pages_show_list, pages_read_engagement, pages_manage_posts).
9. If your account has more than one Page, the server opens `/auth/facebook/select-page`; choose the Kebay Page and click Connect.
10. If your account has no Page, the server shows: "This account has no Facebook Page. Create a Page first, then connect again."
11. Verify connection: open http://127.0.0.1:4010/api/health and confirm `{ "ok": true, ... }`.
12. The Page ID, Page name, and encrypted Page token are stored in the local SQLite database (data/kebay.db). Never share them.

## Part 3: API keys (optional but recommended)

- [ ] OPENAI_API_KEY (for script generation)
- [ ] GEMINI_API_KEY (alternative LLM)
- [ ] PEXELS_API_KEY (stock footage)
- [ ] PIXABAY_API_KEY (stock footage)

## Part 4: Brand assets

- [ ] Logo file at `assets/logo.png` (1080x1920 or square, PNG with transparency)
- [ ] Any additional brand fonts (Montserrat-Bold, Inter-Regular)

## Part 5: Approval

- [ ] Review generated scripts before enabling full_auto
- [ ] Set `full_auto: true` in config/app.yaml only after testing
- [ ] Provide working public download link before enabling "Download" CTA

## Notes

- DRY_RUN is kept true by default. Never publish without explicit go-ahead.
- All claims must come from config/kebay_facts.yaml only.
- No "Download" CTA until a working public link is provided.