# NuvioTV Stream4Me Italian Providers

Native `NUVIO_JS` multi-provider plugin repository for [NuvioTV](https://github.com/NuvioMedia/NuvioTV) and NuvioMobile, built around `Stream4me/addon` domain discovery, HLS master playlist inspection, and weighted stream importance scoring.

## Included Providers (Ordered by Priority)

| Priority | ID | Provider | Types | Notes |
|---|---|---|---|---|
| 1 | `streamingcommunity` | StreamingCommunity | `movie`, `tv` | Exact `tmdb_id` verification, VixCloud HLS |
| 2 | `vixsrc` | VixSrc | `movie`, `tv` | Direct TMDB lookup, VixCloud HLS |
| 3 | `animeunity` | AnimeUnity | `movie`, `tv` | Animation-only (`TMDB genre 16`), ITA dub + Sub-ITA |

## Installation

1. Open **NuvioTV** / **Nuvio** -> **Settings** -> **Plugins**.
2. Add the repository manifest URL:
   ```text
   https://raw.githubusercontent.com/Rob00t-unimi/nuvio-streamingcommunity-plugin/main/manifest.json
   ```
3. Enable the desired providers.

## Resolution & Scoring Flow

1. Fetches active provider domains dynamically from `Stream4me/addon` (`channels.json`).
2. Resolves streams and inspects the HLS master playlist (`.m3u8`) via `parseM3u8Metadata` to extract real video resolution, peak bitrate (`BANDWIDTH`), audio tracks (`#EXT-X-MEDIA:TYPE=AUDIO`), and subtitle tracks (`#EXT-X-MEDIA:TYPE=SUBTITLES`).
3. Computes a weighted priority score via `computeStreamImportance` (preferred language match, resolution, bitrate, multi-audio, multi-subtitle coverage, adaptive HLS/provider weight) and sorts results descending.
