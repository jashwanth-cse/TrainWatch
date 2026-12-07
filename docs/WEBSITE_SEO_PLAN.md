# TrainWatch search visibility plan

The site is a static, crawlable product website. Its main goal is to help Indian rail travellers understand TrainWatch and install the Android APK. It does not provide live availability or booking in a browser.

## Search intent research, 6 December 2026

Public search results and IRCTC's own terminology suggest these topic groups. This is **intent research, not a ranking of search volume**. Exact India monthly volumes were not available without an authenticated keyword research account. Do not label any phrase “most searched” until validated in Google Ads Keyword Planner for India or with Search Console query data after launch.

| Intent | Candidate phrases to validate | Page |
| --- | --- | --- |
| Discover a train seat | train seat availability, train ticket availability, check train seat availability | Home and seat alerts |
| Respond to a waitlist | waitlisted train ticket alternatives, how to get a seat on a waitlisted train, IRCTC waiting list alternatives | Same-train options |
| Consider a split journey | same train split journey, split train ticket same train, seat available between stations on same train | Same-train options |
| Avoid repeated checks | train seat availability alert, train seat alert app, get notified when train seats are available | Seat alerts |
| Find the brand | TrainWatch app, TrainWatch Android APK | Home |

The broad “IRCTC booking” query has high relevance to the category but the site does **not** book tickets. Avoid using it as a primary target or implying an official relationship. “PNR status,” “train running status,” “Tatkal booking,” and “confirmation prediction” should not be targeted because the app does not provide those features.

## Implemented

- Descriptive, distinct titles, descriptions, one visible H1 per page, canonical URLs, social metadata, and mobile viewport.
- Crawlable HTML copy for the actual app functions, contextual links between feature pages, descriptive screenshot alt text, and clear independent-app/booking limitations.
- `sitemap.xml` and host-level `robots.txt` for `https://trainwatch.jashh.me/`, including on-site privacy and terms pages. Cloudflare's `pages.dev` preview hosts receive `noindex` through `_headers`.
- SoftwareApplication structured data on the product page, with only supported product facts. No invented review, rating, FAQ or aggregate-offer data.
- Real app screenshots retain their original pixel dimensions. Below-the-fold screenshots load lazily. Desktop pages play a local, muted rail video at normal speed; phones and tablets load only a still frame. There is no animation library, external font, or visitor analytics request.

## After the staging changes reach main

1. Connect the `main` branch to Cloudflare Pages with `site` as the output directory, then attach `trainwatch.jashh.me` as the custom domain. Keep the portfolio and APK-download DNS records intact.
2. Confirm the custom HTTPS URL returns the five HTML pages, `robots.txt`, `sitemap.xml`, and the full-resolution images. Confirm the Cloudflare `pages.dev` preview has a `noindex` response header.
3. Verify `jashh.me` as a Domain property in Google Search Console and submit `https://trainwatch.jashh.me/sitemap.xml`. Use URL Inspection for the home and two feature pages.
4. In Search Console Performance, filter country to India. Track queries, impressions, click-through rate, and pages over time. Avoid drawing conclusions from the first few days of sparse data.
5. In Google Ads Keyword Planner, target India and compare the candidate phrases above using historical search-volume estimates. Prioritize terms that match the product and demonstrate real demand; do not chase broad booking queries that the site cannot satisfy.
6. Add genuinely useful pages only when supported by a real feature or original explanation, screenshots, or user questions. Keep policy and feature facts in sync with the app.

Google's guidance: [Search Essentials](https://developers.google.com/search/docs/essentials), [SEO Starter Guide](https://developers.google.com/search/docs/fundamentals/seo-starter-guide), [Search Console setup](https://developers.google.com/search/docs/monitor-debug/search-console-start/), and [Keyword Planner](https://support.google.com/google-ads/answer/7337243).
