# NuvioTV StreamingCommunity Plugin

Native `NUVIO_JS` plugin for [NuvioTV](https://github.com/NuvioMedia/NuvioTV) that resolves StreamingCommunity HLS streams using Stream4Me's domain discovery and VixCloud extraction flow.

## Installation

1. Open **NuvioTV** -> **Settings** -> **Plugins**.
2. Add the repository manifest URL:
   ```text
   https://raw.githubusercontent.com/Rob00t-unimi/nuvio-streamingcommunity-plugin/main/manifest.json
   ```
3. Enable the **StreamingCommunity** scraper.

## Resolution & Scoring Flow

1. Queries TMDB using `TMDB_API_KEY` injected by NuvioTV's QuickJS runtime to retrieve localized title, original title, and release year from `tmdbId`.
2. Fetches the active StreamingCommunity domain from `Stream4me/addon` (`channels.json`).
3. Searches StreamingCommunity (`/it/search`) and verifies exact `tmdb_id` matching on the title detail page (`/it/titles/<id>-<slug>`).
4. Resolves the target `/it/iframe/...` URL (and `/season-<n>` episode ID for TV series) and extracts `window.masterPlaylist` and `window.canPlayFHD` from VixCloud.
5. Fetches and parses the HLS master playlist (`.m3u8`) via `parseM3u8Metadata` to inspect actual video resolution, peak bitrate (`BANDWIDTH`), audio tracks (`#EXT-X-MEDIA:TYPE=AUDIO`), and subtitle tracks (`#EXT-X-MEDIA:TYPE=SUBTITLES`).
6. Computes a weighted stream priority score via `computeStreamImportance` (language match, video resolution, bitrate, multi-audio, multi-subtitle coverage, adaptive HLS/provider weight) and sorts results descending.
