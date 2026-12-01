# ItaStream — Nuvio Plugin for Italian HTTP & Torrent Streams

**ItaStream** is a native `NUVIO_JS` multi-provider plugin repository for **NuvioTV**, **NuvioMobile**, and **Nuvio Desktop**. It unifies Italian direct HTTP/HLS scrapers, an EasyStreams Stremio-protocol bridge (HTTP + Torrent), real-time HLS playlist inspection, multi-field TMDB metadata verification, dual-source torrent seeder verification, and deterministic UI ordering across three dedicated tabs (**Top**, **Torrent**, and **HTTP**).

---

## Table of Contents

1. [Architecture & Multi-Tab Design](#architecture--multi-tab-design)
2. [Installation & Configuration](#installation--configuration)
3. [Providers & Resolution Engines](#providers--resolution-engines)
4. [Metadata Matching & Stream Validation](#metadata-matching--stream-validation)
5. [Scoring, Ranking & Seeder Verification](#scoring-ranking--seeder-verification)
6. [UI Card Layout & Invisible Ordering](#ui-card-layout--invisible-ordering)
7. [Key Engineering Decisions & Trade-offs](#key-engineering-decisions--trade-offs)
8. [Repository Structure & Maintenance](#repository-structure--maintenance)
9. [Evolution & Version History](#evolution--version-history)

---

## Architecture & Multi-Tab Design

Nuvio displays each enabled scraper in `manifest.json` as an independent tab in the stream selection modal. ItaStream exposes **three enabled tabs** (plus one disabled combined fallback), all generated from a single source engine ([`providers/stream4me.js`](providers/stream4me.js)):

| Scraper ID | Tab Label | Mode (`ITASTREAM_MODE`) | Enabled | Purpose |
| :--- | :--- | :--- | :---: | :--- |
| `itastream-top` | `Top` (`\u200BTop`) | `"top"` | Yes | Shows the #1 `StreamingCommunity` stream followed by the #1 ranked active Torrent |
| `itastream-torrent` | `Torrent` (`\u200B\u200BTorrent`) | `"torrent"` | Yes | All verified Torrent streams ranked by EasyStreams priority + logarithmic seed score |
| `itastream-http` | `HTTP` (`\u200B\u200B\u200BHTTP`) | `"http"` | Yes | All direct and bridged HTTP/HLS/MP4 streams sorted by weighted importance score |
| `stream4me` | `ItaStream (Combined)` | `"all"` | No | Single-tab legacy fallback combining Top, Torrent, and HTTP in one list |

### Mode-Specific Execution Optimization

Because Nuvio executes enabled scrapers concurrently, each tab skips work it does not need:

* **`top`**: Queries only `StreamingCommunity`, the EasyStreams bridge, and torrent seeder verification (skips `VixSrc`, `AltadefinizioneStreaming`, and anime providers).
* **`torrent`**: Skips all direct HTTP scrapers entirely; queries only EasyStreams + Torrentio + HTTP tracker `/scrape`.
* **`http`**: Runs all applicable direct HTTP scrapers + EasyStreams HTTP bridge; skips Torrentio and HTTP tracker `/scrape`.
* **`all`**: Runs the full pipeline and outputs Top, Torrent, and HTTP sequentially.

### Execution Pipeline

```text
getStreams(tmdbId, mediaType, season, episode)
 ├── Parallel bootstrap:
 │    ├── getTmdbMeta()         -> IT/EN/Original titles, year, runtime, IMDb ID, Animation genre flag
 │    └── getChannelsConfig()   -> Dynamic provider domains from Stream4Me channels.json
 │
 ├── Parallel retrieval (filtered by ITASTREAM_MODE):
 │    ├── Direct HTTP scrapers  -> StreamingCommunity, VixSrc, AltadefinizioneStreaming
 │    │                            (+ AnimeUnity, AnimeWorld, AnimeSaturn if TMDB genre 16)
 │    ├── EasyStreams bridge    -> /stream/{movie|series}/{imdbId}.json (5s AbortController timeout)
 │    └── Torrentio seeder map  -> torrentio.strem.fun (3.5s timeout, skipped in "http" mode)
 │
 ├── HTTP post-processing:
 │    ├── Deduplicate by base URL (query stripped) & normalized provider key
 │    │   (direct Stream4Me scrapers always take precedence over EasyStreams HTTP duplicates)
 │    └── Sort: StreamingCommunity pinned #1, remaining descending by computeStreamImportance()
 │
 ├── Torrent post-processing (skipped in "http" mode):
 │    ├── Deduplicate by lowercase 40-char infoHash
 │    ├── Batch HTTP tracker /scrape (up to 3 trackers, up to 40 hashes, 2s timeout, bencode decode)
 │    ├── Merge max(Torrentio seeds, HTTP tracker seeds) per infoHash
 │    ├── Estimate average bitrate from videoSize / TMDB runtime
 │    ├── Filter: drop 0-seed torrents; drop N/D torrents if >= 1 verified (> 0) torrent exists
 │    └── Sort by combined 0-100 score: EasyStreams rank (0-60) + logarithmic seed score (0-40)
 │
 └── Output formatting:
      └── Clone entries, strip internal fields, apply invisible \u200B codepoint ordering prefixes
```

---

## Installation & Configuration

### Installing in Nuvio

1. Open **NuvioTV**, **NuvioMobile**, or **Nuvio Desktop** -> **Settings** -> **Plugins**.
2. Add the repository manifest URL:
   ```text
   https://raw.githubusercontent.com/Rob00t-unimi/nuvio-streamingcommunity-plugin/main/manifest.json
   ```
3. Keep **`Top`**, **`Torrent`**, and **`HTTP`** enabled. Disable any standalone EasyStreams addon in Nuvio to prevent duplicate entries.

> **CDN Cache Note:** `raw.githubusercontent.com` serves files with `Cache-Control: max-age=300`. After pushing a new release to `main`, allow up to 5 minutes for the GitHub CDN cache to expire before updating in Nuvio.

### Runtime Settings (`SCRAPER_SETTINGS`)

The plugin expects the host runtime to provide `TMDB_API_KEY` (standard in Nuvio). Optional overrides can be supplied via `globalThis.SCRAPER_SETTINGS`:

| Setting | Fallback | Description |
| :--- | :--- | :--- |
| `SCRAPER_SETTINGS.tmdbApiKey` | `globalThis.TMDB_API_KEY` | TMDB v3 API key used for localized titles, IMDb IDs, runtime, and genre detection |
| `SCRAPER_SETTINGS.easyStreamsUrl` | Embedded `DEFAULT_EASYSTREAMS_URL` | Custom EasyStreams Stremio manifest/base URL (trailing `/manifest.json` is stripped automatically) |

### Embedded Default EasyStreams Configuration

The built-in `DEFAULT_EASYSTREAMS_URL` points to `easystreams.realbestia.com` with a pre-tuned base64 configuration designed to complement ItaStream's direct scrapers without redundant scraping:

* **Stream preference:** `torrent`
* **Disabled overlapping providers:** `vidxgo`, `altadefinizionestreaming`, `animeunity`, `streamingcommunity`, `vidfast`, `cinejoydual`
* **Languages:** `ITA,ENG`
* **Sort order:** `language` -> `resolution` -> `quality` -> `encode` -> `audioTag` -> `audioChannel` -> `size`
* **Preferred order:** `2160P` down to `UNKNOWN`; `BLURAY-REMUX` / `BLURAY` / `WEB-DL` / `WEBRIP` / `HDRIP`; `ATMOS` / `DD+` / `DD` / `DTS:X` / `DTS-HD-MA`; `7.1` / `6.1` / `5.1`; `HEVC` / `H265` / `AVC` / `AV1`
* **Caps & filters:** max `5` torrents per resolution, max `40 GB` for movies, max `15 GB` for series episodes; excludes `360P`, `240P`, `CAM`, `TS`, `TC`, and `SCR`.

---

## Providers & Resolution Engines

### Dynamic Domain Resolution

Italian streaming domains rotate frequently. Before scraping, ItaStream refreshes host URLs from remote registries while retaining hardcoded fallbacks (`DEFAULT_HOSTS`):

* **`Stream4me/addon/channels.json`**: Updates `streamingcommunity`, `vixsrc`, `animeunity`, `animeworld`, and `animesaturn`.
* **`realbestia1/domains/domains.json`**: Updates `altadefinizionestreaming` (`ADS`) and its session cookie (`ADS_COOKIE`).

### Direct Scrapers

| Provider | Scope | Match Strategy | Stream Format | Inspection & Guards | Reliability Weight |
| :--- | :--- | :--- | :--- | :--- | :---: |
| **StreamingCommunity** | Movies & TV | Inertia `data-page` search -> top-5 candidate scoring -> exact `tmdb_id` verification | HLS (VixCloud) | Full M3U8 audio/sub/bitrate parsing + `#EXTINF` duration | `30` |
| **VixSrc** | Movies & TV | Direct TMDB ID lookup (`/api/{movie\|tv}/{tmdbId}`) | HLS | Token/expires/FHD extraction + full M3U8 parsing | `28` |
| **AltadefinizioneStreaming** | Movies & TV | Direct TMDB ID API (`/api/player-sources/{movie\|tv}/{tmdbId}`) | MP4 / HLS | Filters out duplicate `vixsrc.to`, prefers `cdn` provider | `26` |
| **AnimeUnity** | Animation only (TMDB genre `16`) | Multi-query archive search (IT, EN, Original titles) + multi-field metadata match | HLS (VixCloud) | Full M3U8 parsing + dual-threshold HLS duration bounds | `24` |
| **AnimeWorld** | Animation only (TMDB genre `16`) | Multi-query HTML search + `/api/episode/info` + multi-field metadata match | Direct MP4 | Strict `Sub` vs `ITA` regex; scrapes HTML year, type, runtime | `22` |
| **AnimeSaturn** | Animation only (TMDB genre `16`) | Multi-query `/filter` search + Alpine `watchPage(...)` + XOR-decoded playlist | HLS / MP4 | `decodeSaturnXor` base64+XOR decryption; M3U8 + duration bounds | `22` |

### Hoster Resolver Engine

`providers/stream4me.js` embeds a lightweight hoster resolution engine (`resolveHosterUrl`) compatible with QuickJS/Hermes without external dependencies:

* **VixCloud (`resolveVixCloudEmbed`)**: Extracts `window.masterPlaylist` parameters (`token`, `expires`, `h=1` when `canPlayFHD=true`, `b=1` passthrough), downloads the master `.m3u8` for audio/subtitle/bitrate inspection, and reads the first `type=video` media playlist to sum `#EXTINF` segment durations.
* **Dean Edwards Packer (`unpackPacker`)**: Pure-JS base-62 dictionary unpacker supporting `eval(function(p,a,c,k,e,[dr])...)` payloads.
* **SuperVideo / Dropload (`resolveSuperVideoOrDropload`)**: Unpacks obfuscated pages, retries without `Referer` if embed-restricted, and extracts direct `.m3u8` or `.mp4` URLs.
* **MixDrop (`resolveMixDrop`)**: Unpacks `wurl` direct MP4 URLs.
* **Streamtape (`resolveStreamtape`)**: Reconstructs `robotlink` DOM concatenation strings and appends `&stream=1`.

### EasyStreams Addon Bridge

`fetchEasyStreamsAddon()` queries the configured Stremio-compatible endpoint (`/stream/{movie|series}/{imdbId}.json`, falling back to `tmdb:{id}`) with a strict `5000 ms` `AbortController` timeout:

* **Torrent entries (`st.infoHash`)**: Synthesizes a full `magnet:?xt=urn:btih:...` URI including `dn` filename and all `tracker:` entries from `st.sources`; extracts resolution, size, source tag (`BluRay`, `WEB-DL`, etc.), HDR flags (`10bit`, `HDR10+`, `DV`), video codec (`HEVC`, `AVC`), audio codec (`DD`, `Atmos`), and language flags (`ITA`, `ENG`, etc.).
* **HTTP entries (`st.url`)**: Extracts provider label, language/Sub-ITA flags, and proxy request headers, scoring them through `computeStreamImportance()` with `providerWeight: 20`. If a direct ItaStream scraper already returned the same provider or URL, the bridged HTTP entry is discarded during deduplication.

---

## Metadata Matching & Stream Validation

### Text Normalization & Title Similarity

`normalizeText()` strips `(ITA)` / `(Sub ITA)` markers, folds accented Latin characters, removes punctuation, and collapses whitespace. `titleSimilarity()` computes token-level Jaccard similarity (`|A ∩ B| / |A ∪ B|`) across all combinations of candidate titles and TMDB localized (`it-IT`), English (`en-US`), and original titles.

### Multi-Field Metadata Matcher (`evaluateMetadataMatch`)

For providers that do not expose TMDB IDs (such as anime scrapers), candidates are evaluated simultaneously on title similarity, media type (`movie` vs `tv`), release year (`±1` / `±2` years), and runtime (`±15` / `±25` minutes):

| Confidence Tier | Criteria | Score Penalty |
| :--- | :--- | :---: |
| **`certain`** | Verified exact `tmdb_id` / direct TMDB endpoint | `0` |
| **`high`** | `bestSim >= 0.88`, matching type, `yearDiff <= 1`, `runtimeDiff <= 15` (if available) | `-30` |
| **`medium`** | `bestSim >= 0.72`, matching type, `yearDiff <= 2`, `runtimeDiff <= 25` (if available) | `-180` |
| **`low`** | Below medium thresholds (also flagged with `Match: low` on the card) | `-380` |

### HLS Metadata Inspection (`parseM3u8Metadata`)

When an HLS master playlist is retrieved, ItaStream parses:
* `#EXT-X-MEDIA:` (`TYPE=AUDIO` and `TYPE=SUBTITLES`) to normalize ISO language codes (`ISO_LANG_MAP`), count tracks, and detect `isMultiAudio` / `isMultiSub`.
* `#EXT-X-STREAM-INF:` to determine peak vertical `RESOLUTION`, maximum `BANDWIDTH` (converted to `Mbps`), and adaptive `renditionCount`.

### Dual-Threshold Duration Bounds (`isDurationWithinBounds`)

To reject mis-indexed trailers, recap specials, truncated uploads, or merged compilation videos on HLS anime streams (`AnimeUnity`, `AnimeSaturn`), ItaStream sums all `#EXTINF` segment lengths in the video media playlist and compares `actualDurationMin` against TMDB `meta.runtime`:

* **Movies** (`expectedMin >= 30` min): accepts `65%` to `145%` of expected runtime.
* **TV episodes** (`expectedMin >= 10` min): accepts `50%` to `220%` of expected runtime (accommodating double-length premieres/finales).

Streams outside these bounds are logged and discarded.

---

## Scoring, Ranking & Seeder Verification

### 1. HTTP Stream Scoring (`computeStreamImportance`)

Every HTTP/HLS/MP4 stream is scored on a weighted `0–1000+` scale:

| Component | Scoring Formula | Max Points |
| :--- | :--- | :---: |
| **Language Alignment** | Preferred audio (`ITA`): `400`; `Sub-ITA` only: `180`; other: `0` | `400` |
| **Resolution** | `4K` (`>=2160p`): `300`; `1080p`: `240`; `720p`: `160`; `480p`: `80`; lower: `30` | `300` |
| **Peak Bitrate** | `min(100, round(mbps * 15))` | `100` |
| **Multi-Audio** | `40 + min(30, max(0, audioLanguages.length - 1) * 15)` if multi-audio, else `0` | `70` |
| **Subtitles** | `30` if `ITA` subs present + `20 + min(20, max(0, subLanguages.length - 1) * 4)` if multi-sub | `70` |
| **Stream Tech & Reliability** | Adaptive HLS (`renditionCount > 1`: `30`, else `15`) + `min(30, providerWeight)` | `60` |
| **Metadata Match Penalty** | `0` (`certain`), `-30` (`high`), `-180` (`medium`), `-380` (`low`) | `-380` |

In the HTTP list, **`StreamingCommunity` is always pinned first** when present, and all remaining HTTP streams are sorted descending by `importanceScore`.

### 2. Torrent Bitrate Estimation

EasyStreams provides exact file sizes (`behaviorHints.videoSize` in bytes, with regex fallback `parseSizeToBytes` from the description) while TMDB provides `meta.runtime` in minutes. ItaStream computes the average media bitrate with zero extra network calls:

$$\text{Estimated Bitrate (Mbps)} = \frac{\text{videoSize (bytes)} \times 8}{\text{runtime (min)} \times 60 \times 1{,}000{,}000}$$

This value is displayed as `~X.X Mbps` on line 3 of every Torrent card so users can gauge whether a file fits their network capacity before playback.

### 3. Dual-Source Torrent Seeder Verification

Because Nuvio's JS sandbox lacks UDP sockets, ItaStream resolves live seeder counts through two parallel HTTP/HTTPS channels:

1. **Torrentio HTTPS API (`fetchTorrentioSeeds`)**: Runs concurrently with EasyStreams (`3500 ms` timeout) against `https://torrentio.strem.fun/stream/{movie|series}/{imdbId}.json` and parses `👤 <count>` per `infoHash`.
2. **Batch HTTP Tracker `/scrape` (`fetchHttpTrackerSeeds`)**: Extracts up to 3 `http://` or `https://` `/announce` tracker URLs from the EasyStreams torrent `sources`, rewrites `/announce` -> `/scrape`, URL-encodes up to 40 binary 20-byte `infoHash` values into a single GET request (`2000 ms` timeout), and decodes the binary bencoded response (`files[<20-byte-hash>].complete`) using a self-contained `Uint8Array` bencode parser (`decodeBencodeValue` / `parseBencodeScrapeResponse`).

For each `infoHash`, ItaStream takes `Math.max(torrentioSeeds, httpTrackerSeeds)`.

### 4. Torrent Filtering & Combined Ranking (`0–100` Scale)

1. **Dead Torrent Exclusion**: Any torrent confirmed at `0` seeds is always removed.
2. **Safe `N/D` Filtering**: If at least one torrent has verified active seeds (`> 0`), all unverified (`N/D`) torrents are also dropped so the list contains exclusively guaranteed active swarms. If *zero* torrents have verifiable seeds (e.g., niche UDP-only Italian releases or temporary Torrentio rate-limiting), unverified (`N/D`) torrents are preserved as a safety fallback.
3. **Combined Score**: Preserves all EasyStreams multi-factor sorting signals (language, resolution, source quality, codec, audio format, channels, size) while incorporating active swarm health with logarithmic diminishing returns:

$$\text{Combined Score} = \underbrace{\left(\frac{N - i}{N}\right) \times 60}_{\text{EasyStreams Rank Score (0–60)}} + \underbrace{\min\!\left(40,\; \text{round}\!\left(\log_2(\text{seeds} + 1) \times 7.5\right)\right)}_{\text{Logarithmic Seed Score (0–40)}}$$

* `N` is the total number of EasyStreams torrents and `i` is the item's zero-based original index.
* Logarithmic curve highlights: `1` seed -> `8` pt, `3` seeds -> `15` pt, `13` seeds -> `29` pt, `25` seeds -> `35` pt, `36+` seeds -> `39–40` pt (capped at `40`). Unverified `N/D` fallback entries receive `8` pt.
* Ties fall back to original EasyStreams order (`_origIdx`).

---

## UI Card Layout & Invisible Ordering

### 3-Line Card Structure

Every stream card is structured into three clear visual tiers without redundant tags (`quality` is removed via `_hideQualityInCard` so Nuvio does not duplicate the resolution badge, and `• Torrent` is omitted inside the dedicated `Torrent` tab):

* **Line 1 (`name`) — Key Info & Source**:
  * **HTTP / Top HTTP:** `720p • ITA • StreamingCommunity`
  * **Top Torrent:** `4K • 5.02 GB • ITA • Torrent`
  * **Torrent Tab:** `4K • 5.02 GB • ITA`
* **Line 2 (`language`, first line) — Primary Characteristics**:
  * **HTTP:** `Multi-Audio (ITA/ENG) • Multi-Sub (28)`
  * **Torrent:** `BluRay • 10bit | HDR10+ | DV • Multi-Audio (ITA/ENG)`
* **Line 3 (`language`, second line) — Secondary Technical Info**:
  * **HTTP:** `HLS • 2.1 Mbps`
  * **Torrent:** `HEVC • DD • ~5.7 Mbps • 👤 36`

### Deterministic Invisible Ordering (`\u200B`)

Nuvio clients sort scraper tabs and stream cards alphabetically by `name`, which would otherwise scatter ranked results (`1080p` before `4K`, `HTTP` before `Top`, etc.).

Earlier versions enforced order using visible prefixes (`[HTTP 01]`, `[1-TOR 01]`, `01 • Top`, `[01]`), which cluttered the interface. Starting in `v1.8.5`, ItaStream uses repeated **Unicode Zero-Width Spaces** (`\u200B`, codepoint `U+200B = 8203`):

* Because `U+200B` (`8203`) is strictly greater than all printable ASCII characters (`< 128`), in lexicographical codepoint comparison:
  `"\u200B" + A < "\u200B\u200B" + B < "\u200B\u200B\u200B" + C`
  holds true regardless of the visible characters in `A`, `B`, or `C`.
* **Tabs (`manifest.json`)**: `"\u200BTop"`, `"\u200B\u200BTorrent"`, `"\u200B\u200B\u200BHTTP"`.
* **Cards (`zwPrefix(index)`)**: `"\u200B"` repeated `index + 1` times in strict ranked order.

The result is 100% deterministic ordering with zero visible numbering clutter.

---

## Key Engineering Decisions & Trade-offs

### 1. Sandbox Constraints (QuickJS / Hermes / Electron Bridge)

Nuvio plugins run inside sandboxed JavaScript runtimes (`QuickJS` on Android TV, `Hermes` on Mobile, isolated JS contexts on Desktop) exposing standard `fetch`, `URL`, `URLSearchParams`, `AbortController`, `Uint8Array`, and `atob`, with **no Node.js built-ins and no raw UDP sockets**:

* **No BEP-15 UDP tracker scrape**: Most BitTorrent trackers use `udp://`. Rather than failing to report seeders, ItaStream combines HTTPS Torrentio lookups with batch HTTP `/scrape` queries and an embedded pure-JS bencode decoder.
* **No local filesystem / offline download control**: Nuvio plugins only return stream descriptors to the host player. Offline downloading is controlled strictly by the host client (supported only on NuvioMobile Android full builds for HTTP/Debrid sources, not on NuvioTV/Desktop or P2P torrents).

### 2. Why Device Bandwidth Speedtesting Was Experimented With and Removed (`v1.8.6`–`v1.8.9`)

Between `v1.8.6` and `v1.8.8`, ItaStream experimented with measuring the user's current network download speed via `speed.cloudflare.com/__down` to display a live `(rete ~X.X Mbps)` comparison and buffering warning (`⚠️`) alongside each stream's bitrate. The feature was intentionally removed in `v1.8.9` due to three structural limitations observed in real testing on Nuvio Desktop:

1. **Isolated per-tab sandboxes**: Nuvio runs `Top`, `Torrent`, and `HTTP` in separate JS realms that do not share `globalThis`, preventing in-memory cache sharing across tabs and producing three slightly different estimates even when staggered.
2. **IPC fetch buffering overhead**: Inside Nuvio's plugin bridge, `fetch()` buffers responses across the host-to-sandbox boundary before resolving, inflating measured elapsed time with ~`400–600 ms` of DNS/TLS/IPC latency and severely underestimating real line throughput (`~4.3 Mbps` reported vs `~21 Mbps` actual download speed on the same machine).
3. **Payload vs. latency trade-off**: Larger test payloads (`1–2 MB`) improved accuracy on fast connections but risked timeouts on transient network dips and wasted data when browsing catalogs.

Keeping per-stream bitrate estimates (`~X.X Mbps`) without client-side speedtesting delivers clean, accurate, zero-overhead information.

### 3. Animation Genre Gating

Anime scrapers (`AnimeUnity`, `AnimeWorld`, `AnimeSaturn`) are only invoked when TMDB metadata includes genre ID `16` (`Animation`). This avoids unnecessary network requests and eliminates false-positive title matches on live-action movies and series.

### 4. Keeping `Multi-Audio (ITA/ENG)` Explicit

An attempt (`07a354b`) to strip `ITA` from the `Multi-Audio (...)` list when `ITA` already appeared in line 1 was reverted (`f915d1a`) because `Multi-Audio (ENG)` proved confusing—showing the complete track set `Multi-Audio (ITA/ENG)` is clearer at a glance.

### 5. Fault Isolation via `Promise.allSettled` and Timeouts

Every direct scraper runs inside `Promise.allSettled()`, and external bridges (`EasyStreams` at `5s`, `Torrentio` at `3.5s`, HTTP trackers at `2s`) use `AbortController` timeouts with silent empty fallbacks so a single slow or offline upstream never blocks stream loading.

---

## Repository Structure & Maintenance

```text
nuvio-streamingcommunity-plugin/
├── manifest.json                  # Nuvio repository manifest (v1.9.2, 3 active tabs + 1 disabled combined)
├── README.md                      # Technical documentation
├── providers/
│   ├── stream4me.js               # Master unified engine (source of truth; ITASTREAM_MODE defaults to "all")
│   ├── itastream_top.js           # Generated tab bundle (prepends `var ITASTREAM_MODE = "top";`)
│   ├── itastream_torrent.js       # Generated tab bundle (prepends `var ITASTREAM_MODE = "torrent";`)
│   ├── itastream_http.js          # Generated tab bundle (prepends `var ITASTREAM_MODE = "http";`)
│   ├── animeunity.js              # Legacy standalone AnimeUnity scraper (not enabled in manifest)
│   └── vixsrc.js                  # Legacy standalone VixSrc scraper (not enabled in manifest)
└── streamingcommunity.js          # Legacy standalone StreamingCommunity scraper (not enabled in manifest)
```

### Regenerating Tab Bundles After Editing `providers/stream4me.js`

All edits must be made to `providers/stream4me.js`, after which the three tab bundles are regenerated by prepending `var ITASTREAM_MODE = "<mode>";`:

```bash
node -e '
const fs = require("fs"), path = require("path");
const dir = "providers";
const base = fs.readFileSync(path.join(dir, "stream4me.js"), "utf8");
for (const mode of ["top", "torrent", "http"]) {
  fs.writeFileSync(path.join(dir, `itastream_${mode}.js`), `var ITASTREAM_MODE = "${mode}";\n` + base, "utf8");
}
'
```

Remember to bump `"version"` across all entries in `manifest.json` so Nuvio detects the update.

---

## Evolution & Version History

| Phase / Version | Key Commits | Milestones & Architectural Changes |
| :--- | :--- | :--- |
| **Foundation** | `740c6be` – `c99c67d` | Initial `StreamingCommunity` Nuvio plugin; added M3U8 audio/subtitle/bitrate parser and weighted `computeStreamImportance()`; added standalone `VixSrc` and `AnimeUnity` providers and tightened anime title similarity. |
| **Unified Engine (`Stream4Me`)** | `464fd13` – `2946b23` | Unified all scrapers into `providers/stream4me.js` with global importance sorting; added `AnimeWorld`, `AnimeSaturn` (XOR decoder), hoster resolver engine (`Packer`, `SuperVideo`, `Dropload`, `MixDrop`, `Streamtape`), multi-field `evaluateMetadataMatch()`, dual-threshold HLS duration bounds, and `AltadefinizioneStreaming` CDN provider. |
| **EasyStreams Bridge & `ItaStream` Rebrand** | `734fb6e` – `6069f69` | Integrated EasyStreams Stremio bridge (HTTP + Torrent) with 5s timeout, URL/provider deduplication, and `infoHash` deduplication; unified `provider` label and renamed plugin to **ItaStream**. |
| **Multi-Tab Split & Card Redesign (`v1.8.x`)** | `a2fa815` – `770faba` | Evolved from single-tab sections to 3 dedicated enabled tabs (`Top`, `Torrent`, `HTTP`); refined the 3-line card layout (resolution & language first, dropped `EasyJack` label, omitted redundant `Torrent` label in Torrent tab, kept explicit `Multi-Audio (ITA/ENG)`); replaced visible numeric prefixes (`[01]`, `01 •`) with invisible `\u200B` zero-width codepoint ordering (`v1.8.5`). |
| **Bitrate & Bandwidth Experiments (`v1.8.6`–`v1.8.9`)** | `50d620b` – `c4ef812` | Added zero-overhead Torrent bitrate estimation (`videoSize / TMDB runtime`); tested Cloudflare device bandwidth estimation (staggered per tab + 2-step warmup), then removed client bandwidth testing in `v1.8.9` due to sandbox IPC buffering and isolated per-tab contexts while keeping stream bitrate estimates. |
| **Seeder Verification & Combined Ranking (`v1.9.0`–`v1.9.2`)** | `d8c521b` – `3862ce2` | Added parallel Torrentio HTTPS + batch HTTP tracker `/scrape` (pure-JS bencode decoder) seeder lookup; introduced `0–100` combined Torrent ranking (`0–60` EasyStreams rank + `0–40` logarithmic seed curve); filtered out `0`-seed torrents and dropped unverified `N/D` torrents whenever verified active torrents exist. |
