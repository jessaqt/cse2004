# Rooted

Find plants that fit your space, then keep them thriving.

## Pages

**Home (`index.html`)** — Animated koi pond (click or move the pointer for ripples). Two doors lead to Find Plants or My Garden, with a short page fade between sections.

**Find Plants (`find.html`)** — Three ways to discover plants: search by name; filter by indoor/outdoor, light, watering, and pet safety, then browse cards with **Load more**; or **Surprise me** for a random species native near your location (GPS or city), with a short “slot” animation before the reveal. Tap a card or **Care info** to open a popup with photos, care basics, expandable Perenual care tips, and **Add to garden**. Clickable labels on the hero illustration run a name search.

**My Garden (`garden.html`)** — Grid of plants you saved. Each card shows watering status; tap one for a popup where you can log waterings, edit “had it since,” write notes, attach growth photos, read care basics, and remove a plant (with undo). 

## Constraints

**Perenual (plant database)** — The site uses Perenual’s free API: **100 requests per day for everyone combined**, not per visitor. Search lists are cached on the server and in the browser for 30 days so popular lookups rarely cost a request. Species with ID **above 3000** are not on the free plan; the Worker may answer from a small built-in list for common plants, or the UI shows that care details are locked. Some fields on the free tier come back as “upgrade” placeholders; the app treats those as missing and fills gaps with iNaturalist photos, Wikipedia blurbs, or bundled images where possible. Perenual-hosted **photos expire after about a day**, so lasting pictures come from iNaturalist or local assets. If the daily limit is hit, new searches wait until tomorrow; preference search can still reuse plants already saved in this browser from earlier runs.

**Your garden** — Saved plants, watering logs, notes, and growth photos live only in **this browser** (`localStorage` and IndexedDB). There is no login or cloud sync (by design for the course). Clearing site data or switching devices starts an empty garden; Find Plants history in `localStorage` is separate and also local.

**Location** — “Surprise me” with native plants needs a place: browser location (you can deny it and type a city) and calls to Open-Meteo, iNaturalist, and a geocoding service over the network.

**Pond home** — The water animation uses WebGL when the browser allows it; otherwise it falls back to a simpler 2D look (`?flat` on the home URL forces the fallback for testing).