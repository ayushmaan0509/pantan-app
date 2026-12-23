# ADR-0017: View PDFs inside the app

- **Status:** Accepted (2026-12-21, owner: "whatever PDF is uploaded, just show me before even
  downloading. Give option to download, that's okay, that share option is also fine, but let me
  view the files at once at least.")
- **Date:** 2026-12-21
- **Supersedes:** ADR-0012 §2's "an uploaded PDF opens in the phone's own PDF app". Nothing else
  in ADR-0012 changes.

## Decision

- Tapping any PDF (catalogues, brochures, the Downloads list) opens it **inside the app's
  viewer straight away**. The pages show as they load. There's no save prompt and no
  hand-off to another app.
- The viewer's footer keeps **Download** (save to the phone, as today) and **Share** (the
  system share sheet). Both are optional.
- **Viewing streams the file.** It isn't added to "Downloads" unless the user taps Download.
  A file already downloaded opens from the phone and works offline.
- The bundled sample PDFs, which the app draws as pages today, keep working.
- **Pages:** fit to width, vertical scroll, pinch to zoom, and a "page X of Y" indicator.
- **Errors:**
  - No network and not downloaded → "Connect to the internet to view this PDF."
  - A broken file → "This PDF couldn't be opened."
  - Retry is offered in both cases.
- Android only, like the rest of the app. A new APK is required; older APKs keep the old
  behaviour.

## Consequences

- One more native component in the app. It's free and open source, with no service and no cost.
- PDFs come from Supabase Storage as today, so the free tier's bandwidth limits apply. Viewing
  a file again after leaving the viewer downloads it again unless it was saved.
