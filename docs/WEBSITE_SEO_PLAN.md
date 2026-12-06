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
- `sitemap.xml` for the GitHub Pages URL, including on-site privacy and terms pages. A project site lives below `/TrainWatch/`, so a `robots.txt` inside that folder would not be recognized as a host-level robots file.
- SoftwareApplication structured data on the product page, with only supported product facts. No invented review, rating, FAQ or aggregate-offer data.
- Real app screenshots retain their original pixel dimensions. Below-the-fold screenshots load lazily; the site uses no JavaScript, external font, animation library, or analytics request.

## After the staging changes reach main

1. Confirm GitHub Pages is enabled and the deployment URL returns the five HTML pages, `robots.txt`, `sitemap.xml`, and the full-resolution images.
2. Verify `https://jashwanth-cse.github.io/TrainWatch/` as a URL-prefix property in Google Search Console and submit `/TrainWatch/sitemap.xml`. Use URL Inspection for the home and two feature pages.
3. In Search Console Performance, filter country to India. Track queries, impressions, click-through rate, and pages over time. Avoid drawing conclusions from the first few days of sparse data.
4. In Google Ads Keyword Planner, target India and compare the candidate phrases above using historical search-volume estimates. Prioritize terms that match the product and demonstrate real demand; do not chase broad booking queries that the site cannot satisfy.
5. Add genuinely useful pages only when supported by a real feature or original explanation, screenshots, or user questions. Keep policy and feature facts in sync with the app.

Google's guidance: [Search Essentials](https://developers.google.com/search/docs/essentials), [SEO Starter Guide](https://developers.google.com/search/docs/fundamentals/seo-starter-guide), [Search Console setup](https://developers.google.com/search/docs/monitor-debug/search-console-start/), and [Keyword Planner](https://support.google.com/google-ads/answer/7337243).
