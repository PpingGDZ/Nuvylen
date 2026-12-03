# Project screenshots

These images render Nuvylen's actual interface using synthetic local fixtures.
The task names, file sizes, paths, and states are examples, not real user records
or speed benchmarks. No external resources are downloaded.

Regenerate from the project root on Windows:

```powershell
node scripts/capture-project-docs.mjs
```

The script uses the project's Playwright dependency and an installed Edge browser.
Set `NUVYLEN_SCREENSHOT_BROWSER` to another compatible Chromium executable if needed.
It launches a fresh isolated context and writes its verification report under
`test-results/`. The screenshots follow the project's MIT license.

The `releases.*.svg` and `guide.*.svg` files are locally authored navigation
artwork for the bilingual project README. They use the app's graphite palette,
contain no external requests or scripts, and follow the project's MIT license.
