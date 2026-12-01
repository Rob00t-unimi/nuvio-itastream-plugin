# ItaStream (NuvioTV Italian Providers)

Native `NUVIO_JS` plugin repository for [NuvioTV](https://github.com/NuvioMedia/NuvioTV) and NuvioMobile, combining Stream4Me direct scrapers with an optional EasyStreams Addon bridge (HTTP + Torrent), deduplication, and deterministic HTTP-first ordering.

## Architecture

- **`stream4me` (`providers/stream4me.js`, enabled by default)**:
  - Runs direct providers in parallel (`StreamingCommunity`, `VixSrc`, `AltadefinizioneStreaming`, `AnimeUnity`, `AnimeWorld`, `AnimeSaturn`) and queries the configured EasyStreams Addon (`SCRAPER_SETTINGS.easyStreamsUrl` with built-in default fallback and 5s timeout).
  - Deduplicates overlapping HTTP providers (preferring direct `Stream4Me` entries with M3U8 inspection and dual-threshold duration validation) and deduplicates Torrents by `infoHash`.
  - Returns **all HTTP streams first** (`StreamingCommunity` always #1 when present, remaining HTTP streams sorted descending by `computeStreamImportance`), followed by **all Torrent streams** in EasyStreams' configured order.
- **Standalone scrapers** (`streamingcommunity`, `vixsrc`, `animeunity`): Available in `manifest.json` with `enabled: false` by default to avoid duplicate execution.

## Installation

1. Open **NuvioTV** / **Nuvio** -> **Settings** -> **Plugins**.
2. Add the repository manifest URL:
   ```text
   https://raw.githubusercontent.com/Rob00t-unimi/nuvio-streamingcommunity-plugin/main/manifest.json
   ```
3. Keep **ItaStream** enabled (and disable any standalone EasyStreams Addon in Nuvio to avoid duplicate results).

## Scoring Criteria

`computeStreamImportance` ranks HTTP streams on a weighted scale combining:
1. Audio/subtitle alignment with `ITA`
2. Real video resolution (`4K` > `1080p` > `720p` > `480p`)
3. Peak bitrate (`BANDWIDTH` in Mbps)
4. Multi-audio track count
5. Multi-subtitle track count
6. Adaptive HLS rendition support, provider reliability weight, and metadata `matchConfidence`
