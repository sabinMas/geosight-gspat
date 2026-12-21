# Changelog

## v2.2.1 (Dec 21, 2026)

- Weather stays current: forecasts and weather alerts are no longer served from a long-lived cache, so the brief stopped showing days-old forecasts and alerts that had ended.
- If an old forecast ever reaches the phone, it is dropped and the phone asks for a fresh one, and ended alerts are hidden.

## v2.2 (Dec 21, 2026)

- Phone-first landing page: Discover, Trail and Hunt tabs, "Brief where I'm standing" and place search in one card at the top. The old three-step setup and v1 wording are gone, and a "What you get" section describes v2.
- Dependable data: in the US, the forecast falls back to the National Weather Service when Open-Meteo doesn't answer, and the brief says so.
- Missing readings say "Not available" with a plain reason instead of a dash, and an empty forecast says so instead of disappearing.
- Score details say "No mapped water found" instead of "unknown distance". Demographics and soil cards say "Not reported" or "Not mapped here".
- Landing page Playwright test runs in CI.

## v2.1 (Dec 18, 2026)

- Saddle finder in the Hunt tab: the nearest low passes between high ground, from USGS 3DEP elevation.
- "What can I see from here?" viewshed in the Discover tab.
- Coordinates for your GPS: lat/long, UTM and MGRS with copy buttons.
- Add to Home Screen: GeoSight opens full screen on a phone, straight into the explorer, with its own icon.
- Playwright tests walk the Franklin demo in 2D and 3D; `view=2d|3d` URL parameter.
- Release process: work lands on `dev`, only merges to `main` deploy (see docs/RELEASING.md).

## v2.0

- LiDAR-first field brief with Discover, Trail and Hunt tabs, walking-time rings, Franklin demo and the rest of the v2 work merged through Dec 18, 2026.
