# TrainWatch website publication

The static product website lives in `site/`. The workflow `.github/workflows/website-pages.yml` publishes that directory when website files reach `main`. Changes on `staging` do not deploy the site. The site links to `releases/latest`, so APK updates do not require website edits.

## One-time GitHub setup

1. In the TrainWatch repository, open **Settings → Pages** and set **Build and deployment → Source** to **GitHub Actions**. GitHub Pages must be enabled for the repository.
2. Merge the reviewed staging commit into `main`. Check the **Publish TrainWatch website** workflow and its `github-pages` environment for a successful deployment.
3. Open `https://jashwanth-cse.github.io/TrainWatch/` and check all five pages, screenshots, on-site policy and terms links, and the latest APK link on a phone and desktop browser.
4. In Google Search Console, verify the GitHub Pages URL prefix (or a future custom domain) and submit `https://jashwanth-cse.github.io/TrainWatch/sitemap.xml`. Indexing is not guaranteed and can take time.

The canonical URLs, social metadata, and sitemap use the GitHub Pages URL. If a custom domain is added, change those URLs together and configure the domain in GitHub Pages before publishing. Keep the GitHub latest-release link as the download target.

The website contains no visitor analytics script. Add one only after choosing a privacy approach and updating the Privacy Policy as appropriate. GitHub release download counts are not unique-user counts.

The search visibility plan and post-launch measurement steps are in `docs/WEBSITE_SEO_PLAN.md`. The legal pages reproduce the current draft documents; confirm a retention schedule and obtain legal review before treating them as final notices.
