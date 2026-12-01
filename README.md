# NuvioTV Stream4Me Italian Providers

Native `NUVIO_JS` plugin repository for [NuvioTV](https://github.com/NuvioMedia/NuvioTV) and NuvioMobile, built around `Stream4me/addon` domain discovery, HLS/MP4 inspection, JS hoster resolvers, and global weighted stream importance ranking.

## Architecture

- **`stream4me` (`providers/stream4me.js`, enabled by default)**: Runs all active providers in parallel (`StreamingCommunity`, `VixSrc`, `AnimeUnity`, `AnimeWorld`, `AnimeSaturn`), evaluates every stream with `computeStreamImportance()`, and returns a single globally sorted list by descending `importanceScore`.
- **Hoster Resolver Engine**: Includes a pure-JS Dean Edwards `p,a,c,k,e,d` unpacker (`unpackPacker`) and resolvers for `VixCloud`, `SuperVideo`, `Dropload`, `MixDrop`, and `Streamtape`.
- **Standalone scrapers** (`streamingcommunity`, `vixsrc`, `animeunity`): Available in `manifest.json` with `enabled: false` by default to avoid duplicate execution.

## Installation

1. Open **NuvioTV** / **Nuvio** -> **Settings** -> **Plugins**.
2. Add the repository manifest URL:
   ```text
   https://raw.githubusercontent.com/Rob00t-unimi/nuvio-streamingcommunity-plugin/main/manifest.json
   ```
3. Keep **Stream4Me (All-in-One Ranked)** enabled.

## Scoring Criteria

`computeStreamImportance` ranks streams on a weighted scale combining:
1. Audio/subtitle alignment with `ITA`
2. Real video resolution (`4K` > `1080p` > `720p` > `480p`)
3. Peak bitrate (`BANDWIDTH` in Mbps)
4. Multi-audio track count
5. Multi-subtitle track count
6. Adaptive HLS rendition support and provider reliability weight
