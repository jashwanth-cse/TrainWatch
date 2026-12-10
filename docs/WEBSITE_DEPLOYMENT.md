# TrainWatch website deployment

The static website is in `site/`. Its production URL is `https://trainwatch.jashh.me/`. The portfolio at `jashh.me` and APK download service at `download.jashh.me` are separate and should remain unchanged.

## Cloudflare Pages setup

1. In Cloudflare **Workers & Pages**, create a **Pages** project connected to the TrainWatch GitHub repository. Choose `main` as the production branch. Set the build command to none and the build output directory to `site`. Do not enable a framework preset or Pages Functions. Under **Settings → Build → Branch control**, set **Preview branch** to **None** so pushes to `staging` do not start a preview build.
2. In the Pages project, add the custom domain `trainwatch.jashh.me`. Follow Cloudflare's DNS prompt for this subdomain; do not change the root `jashh.me` or `download.jashh.me` records.
3. Merge the tested `staging` changes to `main` using the usual PR workflow. Cloudflare will publish that production branch. A push to `staging` must not publish production.
4. Check that all five pages, `robots.txt`, `sitemap.xml`, policy links, screenshots, the video, and `https://download.jashh.me` work at the custom domain. Confirm MP4 responses use `video/mp4` and accept byte ranges.
5. Run Lighthouse/PageSpeed Insights on the live custom-domain URL. The local results are recorded in `docs/WEBSITE_LIGHTHOUSE_AUDIT.md`; live CDN and field results can differ.

The `_headers` file configures basic security headers and `noindex` for Cloudflare's `pages.dev` preview hosts. It does not block the custom domain. Cloudflare Pages' default CDN caching and browser revalidation are used so repeat visits are fast without holding renamed-in-place assets stale for a day. Avoid adding a broad Cache Rule to the custom domain. The site contains no visitor analytics script. GitHub release download counts are not unique users.

## Search Console after launch

Verify the `jashh.me` Domain property with a DNS TXT record, then add a URL-prefix property for `https://trainwatch.jashh.me/` if you want separate reporting. Submit `https://trainwatch.jashh.me/sitemap.xml`, inspect the home and two feature pages, and monitor indexing and Core Web Vitals. The canonical, Open Graph, structured-data, sitemap, and robots URLs are set for the custom domain. Do not request indexing for a `pages.dev` preview.

The legal pages reproduce the current draft documents. Confirm a retention schedule and obtain legal review before treating them as final notices. Download links use `https://download.jashh.me`, which the owner configured to serve the latest APK.

The shared railway scene uses a 1080p video on standard desktop widths and a 1440p video on capable large displays. It starts after page load when the browser is idle, plays once, and holds its final frame. Hidden tabs pause playback. Tablet, phone, reduced-motion, data-saver, slow-network, and low-memory views use a WebP still and do not request an MP4.
