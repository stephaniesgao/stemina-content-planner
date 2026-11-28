# Stemina content planner

Month-first Instagram calendar, with Week for full captions, colored responsibility tags and Sunday episodes. Only verified public posts and Reels are imported; nothing publishes to Instagram.

## GitHub Pages

One-time repository setup: in Settings → Pages, select **GitHub Actions** as Source. Site creation requires a repository administrator; the default workflow token cannot perform that initial setup. Run manual publishing workflows on **main** only.

Pages reads `public/data/instagram.json`: no Devin login, running VM or database server is required. No storefront source/history or private customer data is included.

The publishing workflow refreshes daily at **00:17 UTC**, on main pushes, or via **Run workflow** in [Actions](https://github.com/stephaniesgao/stemina-content-planner/actions/workflows/pages.yml). GitHub may delay scheduled runs. It checks grid and Reels in an anonymous browser, verifies publication dates, retains history/views and deploys Pages. Instagram blocks retain verified data with original check times and visible warnings.

**Reload latest update** reloads the published snapshot. For an immediate scrape, run the Actions workflow.

## Development

Node **24**: `npm ci`, `npm test`, `npm run build:pages`. The Pages base path is `/stemina-content-planner/`.

`npm run build` builds for a root URL. `npm start` runs the optional local SQLite service on loopback port 3101; `npm run dev` proxies API requests to it. Keep `DATA_DIR` outside build output. Never commit databases, credentials or synthetic published data.

To refresh locally, provide Chrome CDP through `BROWSER_CDP_URL` (default `http://127.0.0.1:29229`) and run `npm run refresh`.

Jasmine: purple Monday/Thursday. Ena: yellow Tuesday/Friday. Stephanie: pink Wednesday/Saturday. Sunday has no person; red EP tags start with EP 1 on November 29, 2026. No schedule tags appear before that date.
