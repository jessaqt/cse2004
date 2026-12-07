# Rooted

Find plants that fit your space, then keep them thriving.

- `index.html`: the pond home page
- `find.html`: Find Plants (search by name, pick by preferences, surprise native plant)
- `garden.html`: My Garden (saved plants, watering, notes, growth photos)

Plain HTML, CSS and JavaScript. No build step.

## Plant data (Perenual)

The free Perenual plan allows **100 requests a day for the whole site**.

- **Running locally:** put your key in `js/config.js` (it's gitignored):
  ```js
  export const PERENUAL_KEY = 'your-key';
  ```
  The pages then ask Perenual directly and save answers in your browser.
- **Live on Cloudflare:** there's no `config.js`. The pages ask `/api/perenual/...` instead, which is
  `functions/api/perenual/[[path]].js` (run by `worker.js`). That function keeps the key secret and saves every answer once
  for **all** visitors, so the same search never costs twice.

## Putting it on Cloudflare

The project is set up as a Cloudflare **Worker** (`wrangler.jsonc` + `worker.js`): it serves the site's files,
and sends `/api/perenual/...` to the proxy in `functions/api/perenual/[[path]].js`.

1. Commit and push this folder to GitHub first. Cloudflare builds from what's on GitHub.
2. In the dashboard: **Workers & Pages → Create application → From Git repository → Connect GitHub**,
   then pick the `cse2004` repo.
3. Settings on the next screen:
   - Project name: `rooted` (must match `"name"` in `wrangler.jsonc`)
   - Root directory / path: `final project`
   - Build command: *(leave empty)*
   - Deploy command: `npx wrangler deploy` (the default)
4. After the first deploy, open the Worker's **Settings → Variables and Secrets → Add**, choose type **Secret**,
   name it `PERENUAL_KEY`, paste your Perenual key, and deploy again (or push any change).

5. **Shared cache (needed on a `workers.dev` address):** Cloudflare's built-in cache only works on your own domain,
   so on `*.workers.dev` the shared saving happens in KV. Go to **Storage & Databases → KV → Create**
   (e.g. name it `rooted-plants`), copy its **ID**, and add this line inside `wrangler.jsonc`, then push:

   ```jsonc
   "kv_namespaces": [{ "binding": "PLANT_CACHE", "id": "paste-the-namespace-id-here" }]
   ```

To check it works, open `https://rooted.<your-subdomain>.workers.dev/api/perenual/v2/species-list?q=monstera`.
You should see plant data. The `X-Rooted-Cache` response header says `miss` the first time, then `kv` (or `edge`).

### Testing the Cloudflare version on your computer (optional)

```bash
echo "PERENUAL_KEY=your-key" > .dev.vars   # gitignored
npx wrangler dev
```

Temporarily rename `js/config.js` while doing this, or the pages will skip the function and call Perenual directly.
