/*
 * NuvioTV unified multi-provider plugin based on Stream4Me.
 * Runs active providers in parallel, inspects M3U8/MP4 metadata,
 * scores every stream with computeStreamImportance(), and returns
 * a single globally sorted list by descending importanceScore.
 *
 * Target runtime: NuvioTV QuickJS / NuvioMobile Hermes (fetch, URL, URLSearchParams, TMDB_API_KEY).
 */

var ITASTREAM_MODE = (typeof ITASTREAM_MODE !== "undefined") ? ITASTREAM_MODE : "all";
var CHANNELS_JSON_URL = "https://raw.githubusercontent.com/Stream4me/addon/master/channels.json";
var ADS_DOMAINS_JSON_URL = "https://raw.githubusercontent.com/realbestia1/domains/refs/heads/main/domains.json";
var DEFAULT_ADS_COOKIE = "sid=32234dfabd14e587764e84405e75e99856c6bef31c6b1752e19897b8ae3d4a21";
var DEFAULT_EASYSTREAMS_URL = "https://easystreams.realbestia.com/eyJzdHJlYW1QcmVmZXJlbmNlIjoidG9ycmVudCIsImRpc2FibGVkUHJvdmlkZXJzIjoidmlkeGdvLGFsdGFkZWZpbml6aW9uZXN0cmVhbWluZyxhbmltZXVuaXR5LHN0cmVhbWluZ2NvbW11bml0eSx2aWRmYXN0LGNpbmVqb3lkdWFsIiwiZWFzeUphY2tMYW5ndWFnZSI6IklUQSxFTkciLCJlYXN5SmFja1NvcnRPcmRlciI6WyJsYW5ndWFnZSIsInJlc29sdXRpb24iLCJxdWFsaXR5IiwiZW5jb2RlIiwiYXVkaW9UYWciLCJhdWRpb0NoYW5uZWwiLCJzaXplIl0sImVhc3lKYWNrUHJlZmVycmVkT3JkZXIiOnsicmVzb2x1dGlvbiI6WyIyMTYwUCIsIjE0NDBQIiwiMTA4MFAiLCI3MjBQIiwiNTc2UCIsIjQ4MFAiLCIzNjBQIiwiMjQwUCIsIlVOS05PV04iXSwicXVhbGl0eSI6WyJCTFVSQVktUkVNVVgiLCJCTFVSQVkiLCJXRUItREwiLCJXRUJSSVAiLCJIRFJJUCIsIkhDLUhELVJJUCIsIkRWRC1SRU1VWCIsIkRWRFJJUCIsIkhEVFYiLCJDQU0iLCJUUyIsIlRDIiwiU0NSIiwiVU5LTk9XTiJdLCJhdWRpb1RhZyI6WyJBVE1PUyIsIkREKyIsIkREIiwiRFRTOlgiLCJEVFMtSEQtTUEiLCJEVFMtSEQiLCJEVFMtRVMiLCJEVFMiLCJUUlVFSEQiLCJQQ00iLCJPUFVTIiwiRkxBQyIsIkFBQyIsIkUtQUMtMyIsIkFDLTMiLCJVTktOT1dOIl0sImF1ZGlvQ2hhbm5lbCI6WyI3LjEiLCI2LjEiLCI1LjEiLCIyLjEiLCIyLjAiLCJTVEVSRU8iLCJNT05PIiwiVU5LTk9XTiJdLCJlbmNvZGUiOlsiSEVWQyIsIkgyNjUiLCJYMjY1IiwiQVZDIiwiSDI2NCIsIlgyNjQiLCJBVjEiLCJYVklEIiwiVkMtMSIsIkRJVlgiLCJNUEVHLTQiLCJVTktOT1dOIl19LCJlYXN5SmFja01heFBlclJlc29sdXRpb24iOiI1IiwiZWFzeUphY2tNYXhNb3ZpZVNpemVHYiI6IjQwIiwiZWFzeUphY2tNYXhTZXJpZXNTaXplR2IiOiIxNSIsImVhc3lKYWNrRGlzYWJsZWRSZXNvbHV0aW9ucyI6WyIzNjBQIiwiMjQwUCJdLCJlYXN5SmFja0Rpc2FibGVkUXVhbGl0eVRhZ3MiOlsiQ0FNIiwiVFMiLCJUQyIsIlNDUiJdfQ/manifest.json";
var EASYSTREAMS_TIMEOUT_MS = 5000;
var DEFAULT_HOSTS = {
    streamingcommunity: "https://streamingcommunityz.here",
    vixsrc: "https://vixsrc.to",
    animeunity: "https://animeunity.cx",
    animeworld: "https://www.animeworld.ac",
    animesaturn: "https://www.animesaturn.net",
    altadefinizionestreaming: "https://altadefinizionestreaming.org",
    scws: "https://vixcloud.cc"
};
var USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

var ISO_LANG_MAP = {
    "ita": "ITA", "it": "ITA",
    "eng": "ENG", "en": "ENG",
    "spa": "SPA", "es": "SPA",
    "fre": "FRE", "fra": "FRE", "fr": "FRE",
    "ger": "GER", "deu": "GER", "de": "GER",
    "por": "POR", "pt": "POR",
    "jpn": "JPN", "ja": "JPN",
    "rus": "RUS", "ru": "RUS",
    "ukr": "UKR", "uk": "UKR",
    "dut": "DUT", "nld": "DUT", "nl": "DUT",
    "gre": "GRE", "ell": "GRE", "el": "GRE"
};

function normalizeLangCode(rawLang) {
    if (!rawLang) return null;
    var base = String(rawLang).toLowerCase().trim().split(/[-_]/)[0];
    if (!base) return null;
    return ISO_LANG_MAP[base] || base.toUpperCase();
}

function decodeHtmlEntities(str) {
    if (!str) return "";
    return String(str)
        .replace(/&quot;/g, '"')
        .replace(/&#039;/g, "'")
        .replace(/&#39;/g, "'")
        .replace(/&#x27;/gi, "'")
        .replace(/&apos;/g, "'")
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">");
}

function normalizeText(text) {
    if (!text) return "";
    return String(text)
        .toLowerCase()
        .replace(/\(ita\)|\(sub\s*ita\)/gi, " ")
        .replace(/[àáâãäå]/g, "a")
        .replace(/[èéêë]/g, "e")
        .replace(/[ìíîï]/g, "i")
        .replace(/[òóôõö]/g, "o")
        .replace(/[ùúûü]/g, "u")
        .replace(/[^a-z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

function titleSimilarity(a, b) {
    var na = normalizeText(a);
    var nb = normalizeText(b);
    if (!na || !nb) return 0;
    if (na === nb) return 1;
    var wa = na.split(" ");
    var wb = nb.split(" ");
    var setB = {};
    for (var i = 0; i < wb.length; i++) setB[wb[i]] = true;
    var common = 0;
    for (var j = 0; j < wa.length; j++) {
        if (setB[wa[j]]) common++;
    }
    var union = wa.length + wb.length - common;
    return union > 0 ? common / union : 0;
}

function extractYear(obj) {
    if (!obj) return null;
    var raw = obj.release_date || obj.first_air_date || null;
    if (!raw && Array.isArray(obj.translations)) {
        for (var i = 0; i < obj.translations.length; i++) {
            var tr = obj.translations[i];
            if (tr && tr.key === "release_date" && tr.value) {
                raw = tr.value;
                break;
            }
        }
    }
    if (!raw) return null;
    var y = parseInt(String(raw).slice(0, 4), 10);
    return isNaN(y) ? null : y;
}

function normalizeMediaType(mediaType) {
    var t = String(mediaType || "movie").toLowerCase().trim();
    if (t === "series" || t === "tvshow" || t === "show" || t === "tv") return "tv";
    return "movie";
}

function extractDataPage(html) {
    if (!html) return null;
    try {
        if (typeof cheerio !== "undefined" && cheerio && typeof cheerio.load === "function") {
            var $ = cheerio.load(html);
            var attr = $("[data-page]").first().attr("data-page");
            if (attr) return JSON.parse(attr);
        }
    } catch (e) {}

    var match = html.match(/data-page="([^"]+)"/);
    if (!match || !match[1]) return null;
    try {
        return JSON.parse(decodeHtmlEntities(match[1]));
    } catch (e2) {
        return null;
    }
}

async function fetchText(url, extraHeaders) {
    var headers = {
        "User-Agent": USER_AGENT,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "it-IT,it;q=0.9,en-US;q=0.8,en;q=0.7"
    };
    if (extraHeaders) {
        var keys = Object.keys(extraHeaders);
        for (var i = 0; i < keys.length; i++) headers[keys[i]] = extraHeaders[keys[i]];
    }
    var res = await fetch(url, { method: "GET", headers: headers });
    if (!res || !res.ok) throw new Error("HTTP " + (res ? res.status : 0) + " for " + url);
    return await res.text();
}

async function fetchJson(url, extraHeaders) {
    var headers = {
        "User-Agent": USER_AGENT,
        "Accept": "application/json"
    };
    if (extraHeaders) {
        var keys = Object.keys(extraHeaders);
        for (var i = 0; i < keys.length; i++) headers[keys[i]] = extraHeaders[keys[i]];
    }
    var res = await fetch(url, { method: "GET", headers: headers });
    if (!res || !res.ok) throw new Error("HTTP " + (res ? res.status : 0) + " for " + url);
    return await res.json();
}

async function getChannelsConfig() {
    var hosts = {
        streamingcommunity: DEFAULT_HOSTS.streamingcommunity,
        vixsrc: DEFAULT_HOSTS.vixsrc,
        animeunity: DEFAULT_HOSTS.animeunity,
        animeworld: DEFAULT_HOSTS.animeworld,
        animesaturn: DEFAULT_HOSTS.animesaturn
    };
    var settledCfg = await Promise.allSettled([
        fetchJson(CHANNELS_JSON_URL),
        fetchJson(ADS_DOMAINS_JSON_URL)
    ]);
    if (settledCfg[0].status === "fulfilled" && settledCfg[0].value) {
        var direct = settledCfg[0].value.direct || {};
        if (direct.streamingcommunity) hosts.streamingcommunity = String(direct.streamingcommunity).replace(/\/+$/, "");
        if (direct.vixsrc) hosts.vixsrc = String(direct.vixsrc).replace(/\/+$/, "");
        if (direct.animeunity) hosts.animeunity = String(direct.animeunity).replace(/\/+$/, "");
        if (direct.animeworld) hosts.animeworld = String(direct.animeworld).replace(/\/+$/, "");
        if (direct.animesaturn) hosts.animesaturn = String(direct.animesaturn).replace(/\/+$/, "");
    }
    if (settledCfg[1].status === "fulfilled" && settledCfg[1].value) {
        var dom = settledCfg[1].value;
        if (dom.sc) hosts.streamingcommunity = String(dom.sc).trim().replace(/\/+$/, "");
        if (dom.vixsrc) hosts.vixsrc = String(dom.vixsrc).trim().replace(/\/+$/, "");
        if (dom.au) hosts.animeunity = String(dom.au).trim().replace(/\/+$/, "");
        if (dom.ADS) hosts.altadefinizionestreaming = String(dom.ADS).trim().replace(/\/+$/, "");
        if (dom.ADS_COOKIE) hosts.adsCookie = String(dom.ADS_COOKIE).trim();
    }
    return hosts;
}

async function getTmdbMeta(tmdbId, mediaType) {
    var apiKey = (typeof TMDB_API_KEY !== "undefined" && TMDB_API_KEY)
        ? TMDB_API_KEY
        : (globalThis.SCRAPER_SETTINGS && globalThis.SCRAPER_SETTINGS.tmdbApiKey) || "";
    if (!apiKey) return null;

    var endpoint = mediaType === "tv" ? "tv" : "movie";
    var itUrl = "https://api.themoviedb.org/3/" + endpoint + "/" + encodeURIComponent(String(tmdbId)) +
        "?api_key=" + encodeURIComponent(apiKey) + "&language=it-IT&append_to_response=external_ids";
    var data = await fetchJson(itUrl);
    if (!data) return null;

    var genres = Array.isArray(data.genres) ? data.genres : [];
    var isAnimation = false;
    for (var i = 0; i < genres.length; i++) {
        if (Number(genres[i].id) === 16) {
            isAnimation = true;
            break;
        }
    }

    var enTitle = "";
    if (isAnimation) {
        try {
            var enUrl = "https://api.themoviedb.org/3/" + endpoint + "/" + encodeURIComponent(String(tmdbId)) +
                "?api_key=" + encodeURIComponent(apiKey) + "&language=en-US";
            var enData = await fetchJson(enUrl);
            enTitle = (enData && (enData.title || enData.name)) || "";
        } catch (e) {}
    }

    var imdbId = data.imdb_id || (data.external_ids && data.external_ids.imdb_id) || null;

    var runtime = null;
    if (endpoint === "movie" && typeof data.runtime === "number" && data.runtime > 0) {
        runtime = data.runtime;
    } else if (endpoint === "tv" && Array.isArray(data.episode_run_time) && data.episode_run_time.length > 0) {
        runtime = data.episode_run_time[0];
    }

    return {
        tmdbId: Number(tmdbId),
        imdbId: imdbId,
        title: data.title || data.name || "",
        enTitle: enTitle,
        originalTitle: data.original_title || data.original_name || "",
        year: extractYear(data),
        runtime: runtime,
        isAnimation: isAnimation
    };
}

function parseM3u8Attributes(line) {
    var attrs = {};
    var attrRegex = /([A-Z0-9-]+)=("([^"]*)"|([^,]*))/g;
    var m;
    while ((m = attrRegex.exec(line)) !== null) {
        attrs[m[1]] = m[3] !== undefined ? m[3] : m[4];
    }
    return attrs;
}

function pushUnique(list, seen, value) {
    if (value && !seen[value]) {
        seen[value] = true;
        list.push(value);
    }
}

function parseM3u8Metadata(m3u8Text, fallbackCanPlayFHD) {
    var audioLanguages = [];
    var audioSeen = {};
    var audioTrackCount = 0;
    var subtitleLanguages = [];
    var subtitleSeen = {};
    var subtitleTrackCount = 0;
    var maxHeight = 0;
    var maxBandwidthBps = 0;
    var renditionCount = 0;

    if (m3u8Text && typeof m3u8Text === "string") {
        var lines = m3u8Text.split(/\r?\n/);
        for (var i = 0; i < lines.length; i++) {
            var line = lines[i].trim();
            if (!line) continue;
            if (line.indexOf("#EXT-X-MEDIA:") === 0) {
                var mediaAttrs = parseM3u8Attributes(line.slice(13));
                var mType = String(mediaAttrs.TYPE || "").toUpperCase();
                var langCode = normalizeLangCode(mediaAttrs.LANGUAGE || mediaAttrs.NAME);
                if (mType === "AUDIO") {
                    audioTrackCount++;
                    pushUnique(audioLanguages, audioSeen, langCode);
                } else if (mType === "SUBTITLES") {
                    subtitleTrackCount++;
                    pushUnique(subtitleLanguages, subtitleSeen, langCode);
                }
            } else if (line.indexOf("#EXT-X-STREAM-INF:") === 0) {
                renditionCount++;
                var streamAttrs = parseM3u8Attributes(line.slice(18));
                var bw = parseInt(streamAttrs.BANDWIDTH || "0", 10);
                if (!isNaN(bw) && bw > maxBandwidthBps) maxBandwidthBps = bw;
                if (streamAttrs.RESOLUTION) {
                    var h = parseInt((streamAttrs.RESOLUTION.split("x")[1] || "0"), 10);
                    if (!isNaN(h) && h > maxHeight) maxHeight = h;
                }
            }
        }
    }

    if (maxHeight <= 0) maxHeight = fallbackCanPlayFHD ? 1080 : 720;
    var qualityLabel = maxHeight >= 2160 ? "4K" :
        maxHeight >= 1080 ? "1080p" :
        maxHeight >= 720 ? "720p" :
        maxHeight >= 480 ? "480p" : (maxHeight + "p");

    return {
        maxHeight: maxHeight,
        qualityLabel: qualityLabel,
        maxBandwidthBps: maxBandwidthBps,
        mbps: maxBandwidthBps > 0 ? (maxBandwidthBps / 1000000).toFixed(1) : null,
        renditionCount: renditionCount,
        audioLanguages: audioLanguages,
        audioTrackCount: audioTrackCount,
        isMultiAudio: audioTrackCount > 1 || audioLanguages.length > 1,
        subtitleLanguages: subtitleLanguages,
        subtitleTrackCount: subtitleTrackCount,
        isMultiSub: subtitleTrackCount > 1 || subtitleLanguages.length > 1
    };
}

/**
 * Multi-field primary metadata matcher.
 * Evaluates IDs, title similarity, release year, content type, and runtime simultaneously.
 * Low-confidence matches receive a heavy score penalty so they sink to the bottom.
 */
function evaluateMetadataMatch(cand, tmdbMeta, expectedType) {
    if (cand && cand.exactId) {
        return { confidence: "certain", penalty: 0, matchedFields: ["id"] };
    }

    var candTitles = Array.isArray(cand.titles) ? cand.titles : [cand.title || ""];
    var tmdbTitles = [tmdbMeta.title, tmdbMeta.enTitle, tmdbMeta.originalTitle].filter(Boolean);
    var bestSim = 0;
    for (var i = 0; i < candTitles.length; i++) {
        if (!candTitles[i]) continue;
        for (var j = 0; j < tmdbTitles.length; j++) {
            var s = titleSimilarity(candTitles[i], tmdbTitles[j]);
            if (s > bestSim) bestSim = s;
        }
    }

    var matched = [];
    if (bestSim >= 0.90) matched.push("title_exact");
    else if (bestSim >= 0.75) matched.push("title_partial");

    var typeOk = true;
    if (cand.type && expectedType) {
        var ct = String(cand.type).toLowerCase();
        if (expectedType === "movie") typeOk = ct === "movie";
        else typeOk = ct !== "movie";
        if (typeOk) matched.push("type");
    }

    var yearDiff = null;
    if (tmdbMeta.year && cand.year) {
        yearDiff = Math.abs(Number(tmdbMeta.year) - Number(cand.year));
        if (yearDiff <= 1) matched.push("year");
    }

    var runtimeDiff = null;
    if (tmdbMeta.runtime && cand.runtime) {
        runtimeDiff = Math.abs(Number(tmdbMeta.runtime) - Number(cand.runtime));
        if (runtimeDiff <= 15) matched.push("runtime");
    }

    var confidence = "low";
    var penalty = -380;

    if (bestSim >= 0.88 && typeOk && yearDiff !== null && yearDiff <= 1 && (runtimeDiff === null || runtimeDiff <= 15)) {
        confidence = "high";
        penalty = -30;
    } else if (bestSim >= 0.72 && typeOk && (yearDiff === null || yearDiff <= 2) && (runtimeDiff === null || runtimeDiff <= 25)) {
        confidence = "medium";
        penalty = -180;
    }

    return {
        confidence: confidence,
        penalty: penalty,
        bestSim: bestSim,
        matchedFields: matched
    };
}

/**
 * Weighted stream importance scorer (0-1000+ scale).
 */
function computeStreamImportance(metrics, options) {
    var opts = options || {};
    var preferredLang = normalizeLangCode(opts.preferredLang || "ITA");
    var subItaFlag = !!opts.subItaFlag;
    var providerWeight = typeof opts.providerWeight === "number" ? opts.providerWeight : 25;
    var matchConfidence = opts.matchConfidence || "certain";
    var matchPenalty = typeof opts.matchPenalty === "number" ? opts.matchPenalty : (
        matchConfidence === "certain" ? 0 :
        matchConfidence === "high" ? -30 :
        matchConfidence === "medium" ? -180 : -380
    );

    var hasPreferredAudio = metrics.audioLanguages.length > 0
        ? metrics.audioLanguages.indexOf(preferredLang) !== -1
        : !subItaFlag;
    var hasPreferredSub = metrics.subtitleLanguages.indexOf(preferredLang) !== -1 || subItaFlag;

    var languageScore = hasPreferredAudio ? 400 : (hasPreferredSub ? 180 : 0);
    var h = metrics.maxHeight || 0;
    var resolutionScore = h >= 2160 ? 300 : h >= 1080 ? 240 : h >= 720 ? 160 : h >= 480 ? 80 : 30;
    var mbps = metrics.maxBandwidthBps > 0 ? (metrics.maxBandwidthBps / 1000000) : 0;
    var bitrateScore = Math.min(100, Math.round(mbps * 15));
    var multiAudioScore = metrics.isMultiAudio ? 40 + Math.min(30, Math.max(0, metrics.audioLanguages.length - 1) * 15) : 0;
    var subtitleScore = (hasPreferredSub ? 30 : 0) +
        (metrics.isMultiSub ? 20 + Math.min(20, Math.max(0, metrics.subtitleLanguages.length - 1) * 4) : 0);
    var streamTechScore = (metrics.renditionCount > 1 ? 30 : 15) + Math.min(30, Math.max(0, providerWeight));

    var rawTotal = languageScore + resolutionScore + bitrateScore + multiAudioScore + subtitleScore + streamTechScore + matchPenalty;

    return {
        score: Math.max(0, rawTotal),
        matchConfidence: matchConfidence,
        hasPreferredAudio: hasPreferredAudio,
        hasPreferredSub: hasPreferredSub
    };
}

function buildResultEntry(providerName, metrics, importance, subItaFlag, displayName, epSuffix, url, type, headers) {
    var audioPrimary = metrics.audioLanguages[0] || null;
    var primaryLang;
    if (importance.hasPreferredAudio) {
        primaryLang = "ITA";
    } else if (subItaFlag) {
        primaryLang = (audioPrimary && audioPrimary !== "ITA") ? (audioPrimary + " • Sub-ITA") : "Sub-ITA";
    } else {
        primaryLang = audioPrimary || "UNK";
    }

    var row2Parts = [];
    if (metrics.isMultiAudio && metrics.audioLanguages.length > 0) {
        row2Parts.push("Multi-Audio (" + metrics.audioLanguages.join("/") + ")");
    }
    if (metrics.isMultiSub) {
        row2Parts.push("Multi-Sub (" + metrics.subtitleTrackCount + ")");
    } else if (metrics.subtitleTrackCount === 1 && metrics.subtitleLanguages.length > 0 && !subItaFlag) {
        row2Parts.push("Sub " + metrics.subtitleLanguages[0]);
    }
    if (importance.matchConfidence === "low") {
        row2Parts.push("Match: low");
    }

    var row3Parts = [String(type || "http").toUpperCase()];
    if (metrics.mbps) row3Parts.push(metrics.mbps + " Mbps");

    var subtitleLines = [];
    if (row2Parts.length > 0) subtitleLines.push(row2Parts.join(" • "));
    if (row3Parts.length > 0) subtitleLines.push(row3Parts.join(" • "));

    var titleParts = [metrics.qualityLabel];
    if (metrics.mbps) titleParts.push(metrics.mbps + " Mbps");
    if (metrics.audioLanguages.length > 0) titleParts.push("Audio: " + metrics.audioLanguages.join("/"));
    if (metrics.subtitleTrackCount > 0) titleParts.push("Sub: " + metrics.subtitleTrackCount);

    return {
        name: metrics.qualityLabel + " • " + primaryLang + " • " + providerName,
        title: (displayName ? (displayName + epSuffix + " ") : (epSuffix ? (epSuffix.trim() + " ") : "")) + "(" + titleParts.join(" | ") + ")",
        url: url,
        quality: metrics.qualityLabel,
        _hideQualityInCard: true,
        language: subtitleLines.join("\n"),
        provider: "ItaStream",
        sourceProvider: providerName,
        type: type,
        importanceScore: importance.score,
        matchConfidence: importance.matchConfidence,
        headers: headers
    };
}

function isDurationWithinBounds(actualMin, expectedMin, type) {
    if (!actualMin || !expectedMin) return true;
    if (type === "movie" && expectedMin >= 30) {
        return actualMin >= expectedMin * 0.65 && actualMin <= expectedMin * 1.45;
    }
    if (type === "tv" && expectedMin >= 10) {
        return actualMin >= expectedMin * 0.50 && actualMin <= expectedMin * 2.20;
    }
    return true;
}

function parseMasterPlaylistParams(paramsBlock) {
    var out = {};
    if (!paramsBlock) return out;
    var pairRegex = /['"]([a-zA-Z0-9_]+)['"]\s*:\s*(?:'([^']*)'|"([^"]*)"|([0-9]+))/g;
    var m;
    while ((m = pairRegex.exec(paramsBlock)) !== null) {
        out[m[1]] = m[2] !== undefined ? m[2] : (m[3] !== undefined ? m[3] : m[4]);
    }
    return out;
}

async function resolveVixCloudEmbed(embedUrl, refererUrl) {
    var embedHtml = await fetchText(embedUrl, { "Referer": refererUrl });
    var mpMatch = embedHtml.match(/window\.masterPlaylist\s*=\s*\{[\s\S]*?params\s*:\s*\{([\s\S]*?)\}\s*,\s*url\s*:\s*['"]([^'"]+)['"][\s\S]*?window\.canPlayFHD\s*=\s*(true|false)/);
    if (!mpMatch) return null;

    var params = parseMasterPlaylistParams(mpMatch[1]);
    var basePlaylistUrl = mpMatch[2];
    var canPlayFHD = mpMatch[3] === "true";
    if (canPlayFHD) params.h = "1";

    var parsedEmbed = new URL(embedUrl);
    if (parsedEmbed.searchParams && parsedEmbed.searchParams.has("b")) params.b = "1";

    var parsedPlaylist = new URL(basePlaylistUrl);
    var merged = {};
    if (parsedPlaylist.searchParams) {
        parsedPlaylist.searchParams.forEach(function(value, key) { merged[key] = value; });
    }
    var pKeys = Object.keys(params);
    for (var i = 0; i < pKeys.length; i++) merged[pKeys[i]] = params[pKeys[i]];

    var qs = new URLSearchParams(merged).toString();
    var finalUrl = parsedPlaylist.origin + parsedPlaylist.pathname + (qs ? "?" + qs : "");

    var m3u8Text = "";
    var actualDurationMin = null;
    try {
        m3u8Text = await fetchText(finalUrl, { "Referer": parsedEmbed.origin + "/" });
        var videoLine = null;
        var mLines = m3u8Text.split(/\r?\n/);
        for (var li = 0; li < mLines.length; li++) {
            var ln = mLines[li].trim();
            if (ln.indexOf("http") === 0 && ln.indexOf("type=video") !== -1) {
                videoLine = ln;
                break;
            }
        }
        if (videoLine) {
            var vPl = await fetchText(videoLine, { "Referer": parsedEmbed.origin + "/" });
            var extinfRegex = /#EXTINF:([0-9.]+)/g;
            var em, totalSec = 0;
            while ((em = extinfRegex.exec(vPl)) !== null) {
                totalSec += parseFloat(em[1]);
            }
            if (totalSec > 0) actualDurationMin = totalSec / 60;
        }
    } catch (e) {}

    var metrics = parseM3u8Metadata(m3u8Text, canPlayFHD);
    metrics.actualDurationMin = actualDurationMin;

    return {
        url: finalUrl,
        embedOrigin: parsedEmbed.origin,
        metrics: metrics
    };
}

// --- Hoster Resolver Engine (Packer, SuperVideo, Dropload, MixDrop, Streamtape) ---
function unpackPacker(html) {
    if (!html) return "";
    var out = "";
    var packerRegex = /eval\(function\(p,a,c,k,e,[dr]\)\{[\s\S]*?\}\('([\s\S]*?)',\s*(\d+)\s*,\s*(\d+)\s*,\s*'([\s\S]*?)'\.split\('\|'\)/g;
    var m;
    while ((m = packerRegex.exec(html)) !== null) {
        var p = m[1].replace(/\\'/g, "'").replace(/\\\\/g, "\\");
        var a = parseInt(m[2], 10);
        var c = parseInt(m[3], 10);
        var k = m[4].split("|");
        var encodeBase = function(num, radix) {
            var chars = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
            if (num === 0) return "0";
            var res = "";
            while (num > 0) {
                res = chars.charAt(num % radix) + res;
                num = Math.floor(num / radix);
            }
            return res;
        };
        var dict = {};
        while (c--) {
            var key = a <= 36 ? c.toString(a) : encodeBase(c, a);
            dict[key] = k[c] || key;
        }
        out += "\n" + p.replace(/\b\w+\b/g, function(word) {
            return dict[word] !== undefined ? dict[word] : word;
        });
    }
    return out;
}

async function resolveSuperVideoOrDropload(embedUrl, refererUrl) {
    var html = await fetchText(embedUrl, { "Referer": refererUrl || "" });
    if (/Video embed restricted/i.test(html)) {
        html = await fetchText(embedUrl, {});
    }
    var unpacked = unpackPacker(html) + "\n" + html;
    var m3u8Match = unpacked.match(/https?:\/\/[^\s"'<>\\]+\.m3u8[^\s"'<>\\]*/i);
    var mp4Match = unpacked.match(/https?:\/\/[^\s"'<>\\]+\.mp4[^\s"'<>\\]*/i);
    var streamUrl = m3u8Match ? m3u8Match[0] : (mp4Match ? mp4Match[0] : null);
    if (!streamUrl) return null;
    return { url: streamUrl, type: m3u8Match ? "hls" : "mp4", referer: new URL(embedUrl).origin + "/" };
}

async function resolveMixDrop(embedUrl, refererUrl) {
    var html = await fetchText(embedUrl, { "Referer": refererUrl || "" });
    var unpacked = unpackPacker(html) + "\n" + html;
    var wurlMatch = unpacked.match(/wurl\s*=\s*["']([^"']+)["']/i) || unpacked.match(/(\/\/[^\s"'<>]+\.mp4[^\s"'<>]*)/i);
    if (!wurlMatch) return null;
    var u = wurlMatch[1];
    if (u.indexOf("//") === 0) u = "https:" + u;
    return { url: u, type: "mp4", referer: new URL(embedUrl).origin + "/" };
}

async function resolveStreamtape(embedUrl, refererUrl) {
    var html = await fetchText(embedUrl, { "Referer": refererUrl || embedUrl });
    var linkMatch = html.match(/id=['"]robotlink['"][^>]*>([^<]+)<\/div>[\s\S]{0,400}?innerHTML\s*=\s*(['"][^;]+);/);
    var exprMatch = html.match(/getElementById\(['"]robotlink['"]\)\.innerHTML\s*=\s*([^;]+);/i);
    if (!exprMatch) return null;
    var parts = exprMatch[1].match(/['"]([^'"]*)['"]/g);
    if (!parts) return null;
    var joined = parts.map(function(s) { return s.slice(1, -1); }).join("");
    if (joined.indexOf("//") === 0) joined = "https:" + joined;
    else if (joined.indexOf("http") !== 0) joined = "https:/" + joined;
    return { url: joined + "&stream=1", type: "mp4", referer: embedUrl };
}

async function resolveHosterUrl(embedUrl, refererUrl) {
    if (!embedUrl) return null;
    var low = embedUrl.toLowerCase();
    try {
        if (low.indexOf("vixcloud") !== -1) {
            var vx = await resolveVixCloudEmbed(embedUrl, refererUrl);
            return vx ? { url: vx.url, type: "hls", referer: vx.embedOrigin + "/", metrics: vx.metrics } : null;
        }
        if (low.indexOf("supervideo") !== -1 || low.indexOf("dropload") !== -1) {
            return await resolveSuperVideoOrDropload(embedUrl, refererUrl);
        }
        if (low.indexOf("mixdrop") !== -1) {
            return await resolveMixDrop(embedUrl, refererUrl);
        }
        if (low.indexOf("streamtape") !== -1) {
            return await resolveStreamtape(embedUrl, refererUrl);
        }
    } catch (e) {}
    return null;
}

// --- Provider 1: StreamingCommunity ---
async function scrapeStreamingCommunity(host, tmdbId, type, season, episode, meta) {
    var scCandidates = [];
    var addCand = function(u) {
        var clean = String(u || "").trim().replace(/\/+$/, "");
        if (clean && scCandidates.indexOf(clean) === -1) scCandidates.push(clean);
    };
    addCand("https://streamingcommunityz.here");
    addCand(host);
    addCand("https://streamingcommunityz.mov");
    var searchHtml = "";
    for (var ci = 0; ci < scCandidates.length; ci++) {
        try {
            var candHost = scCandidates[ci];
            var html = await fetchText(candHost + "/it/search?q=" + encodeURIComponent(meta.title), { "Referer": candHost + "/" });
            if (html && html.indexOf("data-page") !== -1) {
                host = candHost;
                searchHtml = html;
                break;
            }
        } catch (e) {}
    }
    if (!searchHtml) return [];
    var searchPage = extractDataPage(searchHtml);
    var titles = (searchPage && searchPage.props && searchPage.props.titles) || [];
    if ((!titles || titles.length === 0) && meta.originalTitle && meta.originalTitle !== meta.title) {
        searchHtml = await fetchText(host + "/it/search?q=" + encodeURIComponent(meta.originalTitle), { "Referer": host + "/" });
        searchPage = extractDataPage(searchHtml);
        titles = (searchPage && searchPage.props && searchPage.props.titles) || [];
    }
    if (!titles.length) return [];

    var scored = titles.map(function(item) {
        var sim = Math.max(titleSimilarity(meta.title, item.name || ""), titleSimilarity(meta.originalTitle || "", item.name || ""));
        var sc = sim * 50 + (String(item.type || "").toLowerCase() === type ? 20 : -40);
        var iy = extractYear(item);
        if (meta.year && iy) {
            var d = Math.abs(meta.year - iy);
            sc += d === 0 ? 25 : (d === 1 ? 12 : -Math.min(d * 5, 30));
        }
        return { item: item, score: sc };
    }).sort(function(a, b) { return b.score - a.score; });

    var match = null;
    var limit = Math.min(scored.length, 5);
    for (var i = 0; i < limit; i++) {
        var cand = scored[i].item;
        try {
            var dHtml = await fetchText(host + "/it/titles/" + cand.id + "-" + (cand.slug || "x"), { "Referer": host + "/" });
            var dPage = extractDataPage(dHtml);
            var detail = dPage && dPage.props && dPage.props.title;
            if (detail && detail.tmdb_id !== undefined && detail.tmdb_id !== null && Number(detail.tmdb_id) === Number(tmdbId)) {
                match = { item: cand, detail: detail };
                break;
            }
        } catch (e) {}
    }
    if (!match) return [];

    var titleId = match.item.id;
    var slug = (match.detail && match.detail.slug) || match.item.slug || "x";
    var iframeUrl = host + "/it/iframe/" + titleId;
    if (type === "tv") {
        var sHtml = await fetchText(host + "/it/titles/" + titleId + "-" + slug + "/season-" + season, { "Referer": host + "/" });
        var sPage = extractDataPage(sHtml);
        var eps = sPage && sPage.props && sPage.props.loadedSeason && sPage.props.loadedSeason.episodes;
        if (!Array.isArray(eps)) return [];
        var epId = null;
        for (var j = 0; j < eps.length; j++) {
            if (Number(eps[j].number) === Number(episode)) { epId = eps[j].id; break; }
        }
        if (!epId) return [];
        iframeUrl += "?episode_id=" + epId;
    }

    var ifHtml = await fetchText(iframeUrl, { "Referer": host + "/" });
    var ifPage = extractDataPage(ifHtml);
    var ifProps = (ifPage && ifPage.props) || {};
    var scwsUrl = (ifProps.scws_url || DEFAULT_HOSTS.scws).replace(/\/+$/, "");
    var embedUrl = ifProps.embedUrl || (ifProps.video && ifProps.video.scws_id ? (scwsUrl + "/embed/" + ifProps.video.scws_id + "?canPlayFHD=1") : null);
    if (!embedUrl) {
        var mIf = ifHtml.match(/<iframe[^>]+src="([^"]+)"/i) || ifHtml.match(/embed_url="([^"]+)"/i);
        embedUrl = mIf ? decodeHtmlEntities(mIf[1]) : null;
    }
    if (!embedUrl) return [];
    if (embedUrl.indexOf("//") === 0) embedUrl = "https:" + embedUrl;
    else if (embedUrl.indexOf("/") === 0) embedUrl = scwsUrl + embedUrl;

    var resolved = await resolveVixCloudEmbed(embedUrl, iframeUrl);
    if (!resolved) return [];

    var isSubIta = Number(match.item.sub_ita || 0) === 1;
    var imp = computeStreamImportance(resolved.metrics, { preferredLang: "ITA", subItaFlag: isSubIta, providerWeight: 30 });
    var displayName = (match.detail && match.detail.name) || match.item.name || meta.title;
    var epSuffix = type === "tv" ? (" S" + String(season).padStart(2, "0") + "E" + String(episode).padStart(2, "0")) : "";

    return [buildResultEntry("StreamingCommunity", resolved.metrics, imp, isSubIta, displayName, epSuffix, resolved.url, "hls", {
        "Referer": resolved.embedOrigin + "/",
        "User-Agent": USER_AGENT
    })];
}

// --- Provider 2: VixSrc ---
async function scrapeVixSrc(host, tmdbId, type, season, episode) {
    var apiUrl = type === "tv"
        ? host + "/api/tv/" + encodeURIComponent(String(tmdbId)) + "/" + season + "/" + episode
        : host + "/api/movie/" + encodeURIComponent(String(tmdbId));
    var targetUrl = type === "tv"
        ? host + "/tv/" + encodeURIComponent(String(tmdbId)) + "/" + season + "/" + episode
        : host + "/movie/" + encodeURIComponent(String(tmdbId));

    var baseHeaders = { "Referer": host + "/", "Origin": host };
    try {
        var apiJson = await fetchJson(apiUrl, baseHeaders);
        if (apiJson && apiJson.src) {
            targetUrl = apiJson.src.indexOf("http") === 0 ? apiJson.src : (host + (apiJson.src.charAt(0) === "/" ? "" : "/") + apiJson.src);
        }
    } catch (e) {}

    var html = await fetchText(targetUrl, baseHeaders);
    var tokenMatch = html.match(/['"]token['"]\s*:\s*['"](\w+)['"]/);
    if (!tokenMatch) return [];
    var urlMatch = html.match(/['"]url['"]\s*:\s*['"]([^'"]+)['"]/);
    if (!urlMatch) return [];

    var rawUrl = urlMatch[1].replace(/\\\//g, "/").replace(/\\u0026/g, "&").replace(/(\/playlist\/[^/?#]+?)(?:\.m3u8)?(?=[?#]|$)/, "$1.m3u8");
    var parsedPlaylist = new URL(rawUrl);
    var params = {};
    if (parsedPlaylist.searchParams) {
        parsedPlaylist.searchParams.forEach(function(value, key) { params[key] = value; });
    }
    params.token = tokenMatch[1];
    var expMatch = html.match(/['"]expires['"]\s*:\s*['"](\d+)['"]/);
    if (expMatch) params.expires = expMatch[1];
    var canPlayFHD = /"canPlayFHD"\s*:\s*true|canPlayFHD\s*=\s*true/.test(html);
    if (canPlayFHD) params.h = "1";
    if (!params.lang) params.lang = "it";

    var qs = new URLSearchParams(params).toString();
    var finalUrl = parsedPlaylist.origin + parsedPlaylist.pathname + (qs ? "?" + qs : "");
    var m3u8Text = "";
    try { m3u8Text = await fetchText(finalUrl, baseHeaders); } catch (e) {}

    var metrics = parseM3u8Metadata(m3u8Text, canPlayFHD);
    var imp = computeStreamImportance(metrics, { preferredLang: "ITA", subItaFlag: false, providerWeight: 28 });
    var epSuffix = type === "tv" ? ("S" + String(season).padStart(2, "0") + "E" + String(episode).padStart(2, "0")) : "";

    return [buildResultEntry("VixSrc", metrics, imp, false, "", epSuffix, finalUrl, "hls", {
        "Referer": host + "/",
        "Origin": host,
        "User-Agent": USER_AGENT
    })];
}

// --- Provider 3: AnimeUnity ---
async function scrapeAnimeUnity(host, type, season, episode, meta) {
    if (!meta.isAnimation) return [];

    var queries = [meta.title, meta.enTitle, meta.originalTitle].filter(Boolean);
    var records = [];
    var seenIds = {};
    for (var q = 0; q < queries.length; q++) {
        try {
            var json = await fetchJson(host + "/api/archive?query=" + encodeURIComponent(queries[q]), { "Referer": host + "/", "X-Requested-With": "XMLHttpRequest" });
            var data = (json && json.data) || [];
            if (Array.isArray(data)) {
                for (var di = 0; di < data.length; di++) {
                    if (data[di] && !seenIds[data[di].id]) {
                        seenIds[data[di].id] = true;
                        records.push(data[di]);
                    }
                }
            }
        } catch (e) {}
    }
    if (!records.length) return [];

    var scored = records.map(function(rec) {
        var cands = [rec.title_eng || "", rec.title || "", rec.title_it || "", rec.title_ja || ""];
        var sim = 0;
        for (var i = 0; i < queries.length; i++) {
            for (var j = 0; j < cands.length; j++) {
                if (cands[j]) sim = Math.max(sim, titleSimilarity(queries[i], cands[j]));
            }
        }
        var sc = sim * 60;
        var rt = String(rec.type || "").toLowerCase();
        if (type === "movie") sc += rt === "movie" ? 20 : -20;
        else sc += rt === "tv" ? 20 : (rt === "movie" ? -25 : -10);
        var ry = rec.year ? parseInt(String(rec.year), 10) : null;
        if (meta.year && ry && !isNaN(ry)) {
            var d = Math.abs(meta.year - ry);
            sc += d === 0 ? 20 : (d === 1 ? 10 : -Math.min(d * 4, 20));
        }
        return { rec: rec, score: sc };
    }).filter(function(x) { return x.score >= 65; }).sort(function(a, b) { return b.score - a.score; });

    if (!scored.length) return [];
    var topTitle = normalizeText(scored[0].rec.title_eng || scored[0].rec.title || scored[0].rec.title_it || "");
    var sameRecords = scored.filter(function(x) {
        return normalizeText(x.rec.title_eng || x.rec.title || x.rec.title_it || "") === topTitle;
    });

    var out = [];
    for (var k = 0; k < Math.min(sameRecords.length, 2); k++) {
        var rec = sameRecords[k].rec;
        try {
            var base = host + "/anime/" + rec.id + "-" + rec.slug;
            var aPage = extractDataPage(await fetchText(base, { "Referer": host + "/" }));
            var loaded = (aPage && aPage.props && aPage.props.loadedEpisodes) || {};
            var eps = Array.isArray(loaded.episodes) ? loaded.episodes : [];
            var targetEp = type === "movie" ? 1 : Number(episode || 1);
            var epObj = null;
            for (var e = 0; e < eps.length; e++) {
                if (Number(eps[e].number) === targetEp) { epObj = eps[e]; break; }
            }
            if (!epObj) continue;

            var epPageUrl = base + "/" + epObj.id;
            var epPage = extractDataPage(await fetchText(epPageUrl, { "Referer": base }));
            var epProps = (epPage && epPage.props) || {};
            var scwsUrl = (epProps.scws_url || DEFAULT_HOSTS.scws).replace(/\/+$/, "");
            var embedUrl = epProps.embedUrl || (epObj.scws_id ? (scwsUrl + "/embed/" + epObj.scws_id + "?canPlayFHD=1&skin=animeunity2") : null);
            if (!embedUrl) continue;
            if (embedUrl.indexOf("//") === 0) embedUrl = "https:" + embedUrl;
            else if (embedUrl.indexOf("/") === 0) embedUrl = scwsUrl + embedUrl;

            var resolved = await resolveVixCloudEmbed(embedUrl, epPageUrl);
            if (!resolved) continue;

            if (!isDurationWithinBounds(resolved.metrics.actualDurationMin, meta.runtime, type)) {
                console.warn("[AnimeUnity] Skipping out-of-bounds stream (" + resolved.metrics.actualDurationMin.toFixed(1) + "m vs expected " + meta.runtime + "m)");
                continue;
            }

            var isDubIta = Number(rec.dub || 0) === 1 || /\(ita\)/i.test((rec.title || "") + " " + (rec.title_eng || ""));
            if (!isDubIta && resolved.metrics.audioLanguages.length === 0) {
                resolved.metrics.audioLanguages = ["JPN"];
                resolved.metrics.subtitleLanguages = ["ITA"];
                resolved.metrics.subtitleTrackCount = 1;
            }
            var matchEval = evaluateMetadataMatch({
                titles: [rec.title_eng, rec.title, rec.title_it, rec.title_ja],
                year: rec.year ? parseInt(String(rec.year), 10) : null,
                type: rec.type,
                runtime: rec.episode_runtime ? parseInt(String(rec.episode_runtime), 10) : null
            }, meta, type);
            var imp = computeStreamImportance(resolved.metrics, {
                preferredLang: "ITA",
                subItaFlag: !isDubIta,
                providerWeight: 24,
                matchConfidence: matchEval.confidence,
                matchPenalty: matchEval.penalty
            });
            var epSuffix = type === "tv" ? (" S" + String(season).padStart(2, "0") + "E" + String(episode).padStart(2, "0")) : "";

            out.push(buildResultEntry("AnimeUnity", resolved.metrics, imp, !isDubIta, decodeHtmlEntities(rec.title_eng || rec.title || ""), epSuffix, resolved.url, "hls", {
                "Referer": resolved.embedOrigin + "/",
                "User-Agent": USER_AGENT
            }));
        } catch (err) {}
    }
    return out;
}

// --- Provider 4: AnimeWorld (Direct MP4) ---
async function scrapeAnimeWorld(host, type, season, episode, meta) {
    if (!meta.isAnimation) return [];

    var queries = [meta.title, meta.enTitle, meta.originalTitle].filter(Boolean);
    var links = [];
    var seen = {};
    for (var q = 0; q < queries.length; q++) {
        try {
            var html = await fetchText(host + "/search?keyword=" + encodeURIComponent(queries[q]), { "Referer": host + "/" });
            var linkRegex = /href="(\/play\/[^"]+)"[^>]*>([^<]{2,120})</gi;
            var m;
            while ((m = linkRegex.exec(html)) !== null) {
                var href = m[1];
                var title = decodeHtmlEntities((m[2] || "").trim());
                if (href && title && !seen[href]) {
                    seen[href] = true;
                    links.push({ href: href, title: title });
                }
            }
            if (links.length > 0 && q > 0) break;
        } catch (e) {}
    }
    if (!links.length) return [];

    var scored = links.map(function(item) {
        var sim = 0;
        for (var i = 0; i < queries.length; i++) {
            sim = Math.max(sim, titleSimilarity(queries[i], item.title));
        }
        return { item: item, score: sim * 100 };
    }).filter(function(x) { return x.score >= 70; }).sort(function(a, b) { return b.score - a.score; });

    if (!scored.length) return [];
    var topNorm = normalizeText(scored[0].item.title);
    var matches = scored.filter(function(x) { return normalizeText(x.item.title) === topNorm; });

    var out = [];
    var seenUrls = {};
    var targetEp = type === "movie" ? "1" : String(episode || 1);
    for (var k = 0; k < Math.min(matches.length, 2); k++) {
        var cand = matches[k].item;
        try {
            var epPageHtml = await fetchText(host + cand.href, { "Referer": host + "/" });
            var epRegex = new RegExp('data-episode-num="' + targetEp + '"[^>]*data-id="([^"]+)"|data-id="([^"]+)"[^>]*data-episode-num="' + targetEp + '"', "i");
            var epMatch = epPageHtml.match(epRegex);
            var epId = epMatch ? (epMatch[1] || epMatch[2]) : null;
            if (!epId && targetEp === "1") {
                var firstId = epPageHtml.match(/data-id="([a-zA-Z0-9]+)"[^>]*data-episode-num="1"/i) || epPageHtml.match(/data-episode-id="([a-zA-Z0-9]+)"/i);
                epId = firstId ? firstId[1] : null;
            }
            if (!epId) continue;

            var info = await fetchJson(host + "/api/episode/info?id=" + encodeURIComponent(epId), { "Referer": host + cand.href });
            if (!info || !info.grabber || !/\.mp4/i.test(info.grabber) || seenUrls[info.grabber]) continue;
            seenUrls[info.grabber] = true;

            var hasSubMarker = /\bsub\b|sub[_-]?ita/i.test(cand.title + " " + info.grabber);
            var isIta = !hasSubMarker && /\(ita\)|[_-]ita(?:\.mp4)?$/i.test(cand.title.trim() + " " + info.grabber.replace(/\.mp4$/i, ""));
            var metrics = {
                maxHeight: 1080,
                qualityLabel: "1080p",
                maxBandwidthBps: 1800000,
                mbps: null,
                renditionCount: 1,
                audioLanguages: isIta ? ["ITA"] : ["JPN"],
                audioTrackCount: 1,
                isMultiAudio: false,
                subtitleLanguages: isIta ? [] : ["ITA"],
                subtitleTrackCount: isIta ? 0 : 1,
                isMultiSub: false
            };

            var awYearMatch = epPageHtml.match(/(?:Data di Uscita|Anno|Uscita)[\s\S]{0,120}?\b((?:19|20)\d{2})\b/i);
            var awYear = awYearMatch ? parseInt(awYearMatch[1], 10) : null;
            var awTypeMatch = epPageHtml.match(/(?:Categoria|Tipo)[\s\S]{0,120}?>\s*(Movie|Film|Serie|TV|OVA|Special)\s*</i);
            var awType = awTypeMatch ? (/movie|film/i.test(awTypeMatch[1]) ? "movie" : "tv") : null;
            var awDurMatch = epPageHtml.match(/(?:Durata)[\s\S]{0,120}?\b(\d{1,3})\s*min/i);
            var awRuntime = awDurMatch ? parseInt(awDurMatch[1], 10) : null;

            var matchEval = evaluateMetadataMatch({
                titles: [cand.title],
                year: awYear,
                type: awType,
                runtime: awRuntime
            }, meta, type);

            var imp = computeStreamImportance(metrics, {
                preferredLang: "ITA",
                subItaFlag: !isIta,
                providerWeight: 22,
                matchConfidence: matchEval.confidence,
                matchPenalty: matchEval.penalty
            });
            var epSuffix = type === "tv" ? (" S" + String(season).padStart(2, "0") + "E" + String(episode).padStart(2, "0")) : "";

            out.push(buildResultEntry("AnimeWorld", metrics, imp, !isIta, cand.title, epSuffix, info.grabber, "mp4", {
                "Referer": host + "/",
                "User-Agent": USER_AGENT
            }));
        } catch (err) {}
    }
    return out;
}

// --- Provider 5: AnimeSaturn ---
function decodeSaturnXor(base64Payload, key) {
    if (!base64Payload) return "";
    var k = key || "as";
    var bin = atob(base64Payload);
    var out = "";
    for (var i = 0; i < bin.length; i++) {
        out += String.fromCharCode(bin.charCodeAt(i) ^ k.charCodeAt(i % k.length));
    }
    return out;
}

async function scrapeAnimeSaturn(host, type, season, episode, meta) {
    if (!meta.isAnimation) return [];

    var queries = [meta.title, meta.enTitle, meta.originalTitle].filter(Boolean);
    var cards = [];
    var seenHref = {};
    for (var q = 0; q < queries.length; q++) {
        try {
            var html = await fetchText(host + "/filter?key=" + encodeURIComponent(queries[q]), { "Referer": host + "/" });
            var cardRegex = /<a\s+href="(\/anime\/[^"]+)"\s+class="ac\s+group"[\s\S]*?<h3\s+class="ac__title">([^<]+)<\/h3>\s*<p\s+class="ac__sub">([^<]*)<\/p>/gi;
            var m;
            while ((m = cardRegex.exec(html)) !== null) {
                var href = m[1];
                var title = decodeHtmlEntities((m[2] || "").trim());
                var sub = decodeHtmlEntities((m[3] || "").trim());
                if (href && !seenHref[href]) {
                    seenHref[href] = true;
                    cards.push({ href: href, title: title, sub: sub });
                }
            }
            if (cards.length > 0 && q > 0) break;
        } catch (e) {}
    }
    if (!cards.length) return [];

    var scored = cards.map(function(c) {
        var sim = 0;
        for (var i = 0; i < queries.length; i++) {
            sim = Math.max(sim, titleSimilarity(queries[i], c.title));
        }
        return { item: c, score: sim * 100 };
    }).filter(function(x) { return x.score >= 70; }).sort(function(a, b) { return b.score - a.score; });

    if (!scored.length) return [];
    var topNorm = normalizeText(scored[0].item.title);
    var matches = scored.filter(function(x) { return normalizeText(x.item.title) === topNorm; });

    var out = [];
    var targetEp = type === "movie" ? "1" : String(episode || 1);
    for (var k = 0; k < Math.min(matches.length, 2); k++) {
        var cand = matches[k].item;
        try {
            var animeHtml = await fetchText(host + cand.href, { "Referer": host + "/" });
            var epRegex = new RegExp('href="(/episode/[^"]+)"[^>]*class="ep-tile"[^>]*title="Episodio\\s+' + targetEp + '"', "i");
            var epMatch = animeHtml.match(epRegex);
            if (!epMatch) continue;

            var playerPath = epMatch[1].replace(/^\/episode\//, "/anime/");
            var watchHtml = await fetchText(host + playerPath, { "Referer": host + cand.href });
            var wpMatch = watchHtml.match(/x-data="watchPage\((\{[\s\S]*?\})\)"/);
            if (!wpMatch) continue;
            var wpData = JSON.parse(decodeHtmlEntities(wpMatch[1]));

            var embedUrl = wpData.initialVideoUrl || "";
            if (!/\/embed\/\d+/.test(embedUrl) && Array.isArray(wpData.servers)) {
                for (var s = 0; s < wpData.servers.length; s++) {
                    if (/\/embed\/\d+/.test(wpData.servers[s].link || "")) {
                        embedUrl = wpData.servers[s].link;
                        break;
                    }
                }
            }
            if (!embedUrl || !/\/embed\/\d+/.test(embedUrl)) continue;

            var embedHtml = await fetchText(embedUrl, { "Referer": host + playerPath });
            var eMatch = embedHtml.match(/window\.__E\s*=\s*\{\s*i\s*:\s*(\d+)\s*,\s*k\s*:\s*"([^"]+)"\s*,\s*e\s*:\s*(\d+)/);
            if (!eMatch) continue;

            var embOrigin = new URL(embedUrl).origin;
            var plUrl = embOrigin + "/embed/" + encodeURIComponent(eMatch[1]) + "/playlist?token=" + encodeURIComponent(eMatch[2]) + "&expires=" + encodeURIComponent(eMatch[3]);
            var plJson = await fetchJson(plUrl, { "Referer": embedUrl, "X-Requested-With": "XMLHttpRequest" });
            var sourceUrl = decodeSaturnXor((plJson && plJson.d) || "", eMatch[2]);
            if (!sourceUrl || /^youtube\//i.test(sourceUrl)) continue;

            var isIta = !/sub/i.test(cand.title + " " + cand.sub) && /\(ita\)|\bita\b/i.test(cand.title + " " + cand.sub);
            var isHls = /\.m3u8/i.test(sourceUrl);
            var metrics;
            if (isHls) {
                var m3u8Text = "";
                try { m3u8Text = await fetchText(sourceUrl, { "Referer": embOrigin + "/" }); } catch (e) {}
                metrics = parseM3u8Metadata(m3u8Text, true);
                if (metrics.audioLanguages.length === 0) metrics.audioLanguages = [isIta ? "ITA" : "JPN"];
                var asVLine = m3u8Text.split(/\r?\n/).find(function(l) { return l.trim().indexOf("http") === 0; });
                if (asVLine) {
                    try {
                        var asVPl = await fetchText(asVLine.trim(), { "Referer": embOrigin + "/" });
                        var em, asSec = 0, exRe = /#EXTINF:([0-9.]+)/g;
                        while ((em = exRe.exec(asVPl)) !== null) asSec += parseFloat(em[1]);
                        if (asSec > 0) metrics.actualDurationMin = asSec / 60;
                    } catch (e) {}
                }
                if (!isDurationWithinBounds(metrics.actualDurationMin, meta.runtime, type)) {
                    console.warn("[AnimeSaturn] Skipping out-of-bounds stream (" + metrics.actualDurationMin.toFixed(1) + "m vs expected " + meta.runtime + "m)");
                    continue;
                }
            } else {
                metrics = {
                    maxHeight: 1080, qualityLabel: "1080p", maxBandwidthBps: 1800000, mbps: null, renditionCount: 1,
                    audioLanguages: [isIta ? "ITA" : "JPN"], audioTrackCount: 1, isMultiAudio: false,
                    subtitleLanguages: isIta ? [] : ["ITA"], subtitleTrackCount: isIta ? 0 : 1, isMultiSub: false
                };
            }

            var asYearMatch = animeHtml.match(/(?:Data di uscita|Anno|Uscita)[\s\S]{0,160}?\b((?:19|20)\d{2})\b/i);
            var asYear = asYearMatch ? parseInt(asYearMatch[1], 10) : null;
            var asTypeMatch = animeHtml.match(/\/filter\?types=\d+[^>]*>[\s\S]{0,160}?<span[^>]*>([^<]+)<\/span>/i);
            var asType = asTypeMatch ? (/movie|film/i.test(asTypeMatch[1]) ? "movie" : "tv") : null;
            var asDurMatch = animeHtml.match(/(?:Durata)[\s\S]{0,160}?\b(\d{1,3})\s*min/i);
            var asRuntime = asDurMatch ? parseInt(asDurMatch[1], 10) : null;

            var matchEval = evaluateMetadataMatch({
                titles: [cand.title],
                year: asYear,
                type: asType,
                runtime: asRuntime
            }, meta, type);

            var imp = computeStreamImportance(metrics, {
                preferredLang: "ITA",
                subItaFlag: !isIta,
                providerWeight: 22,
                matchConfidence: matchEval.confidence,
                matchPenalty: matchEval.penalty
            });
            var epSuffix = type === "tv" ? (" S" + String(season).padStart(2, "0") + "E" + String(episode).padStart(2, "0")) : "";
            out.push(buildResultEntry("AnimeSaturn", metrics, imp, !isIta, cand.title, epSuffix, sourceUrl, isHls ? "hls" : "mp4", {
                "Referer": embOrigin + "/",
                "User-Agent": USER_AGENT
            }));
        } catch (err) {}
    }
    return out;
}

// --- Provider 6: AltadefinizioneStreaming (TMDB API + CDN MP4) ---
async function scrapeAltadefinizioneStreaming(tmdbId, type, season, episode, meta) {
    var baseUrl = DEFAULT_HOSTS.altadefinizionestreaming;
    var cookie = DEFAULT_ADS_COOKIE;
    try {
        var dom = await fetchJson(ADS_DOMAINS_JSON_URL);
        if (dom && dom.ADS) baseUrl = String(dom.ADS).trim().replace(/\/+$/, "");
        if (dom && dom.ADS_COOKIE) cookie = String(dom.ADS_COOKIE).trim();
    } catch (e) {}

    var customAdsCookie = (globalThis.SCRAPER_SETTINGS && globalThis.SCRAPER_SETTINGS.adsCookie)
        ? String(globalThis.SCRAPER_SETTINGS.adsCookie).trim()
        : "";
    if (customAdsCookie) cookie = customAdsCookie;

    var endpoint = type === "tv"
        ? baseUrl + "/api/player-sources/tv/" + encodeURIComponent(String(tmdbId)) + "/" + season + "/" + episode
        : baseUrl + "/api/player-sources/movie/" + encodeURIComponent(String(tmdbId));

    var payload = await fetchJson(endpoint, { "Referer": baseUrl + "/", "Cookie": cookie });
    var sources = (payload && Array.isArray(payload.sources)) ? payload.sources : [];
    if (!sources.length) return [];

    var filtered = sources.filter(function(s) {
        return s && s.url && !/vixsrc\.to/i.test(String(s.url));
    });
    if (!filtered.length) return [];

    var picked = null;
    for (var i = 0; i < filtered.length; i++) {
        if (String(filtered[i].provider || "").toLowerCase() === "cdn") {
            picked = filtered[i];
            break;
        }
    }
    if (!picked) picked = filtered[0];

    var qStr = String(picked.quality || "");
    var h = /2160|4k/i.test(qStr) ? 2160 : (/1080/i.test(qStr) ? 1080 : (/480/i.test(qStr) ? 480 : 720));
    var qLabel = h >= 2160 ? "4K" : (h >= 1080 ? "1080p" : (h >= 480 && h < 720 ? "480p" : "720p"));

    var metrics = {
        maxHeight: h,
        qualityLabel: qLabel,
        maxBandwidthBps: h >= 1080 ? 2500000 : 1500000,
        mbps: null,
        renditionCount: 1,
        audioLanguages: ["ITA"],
        audioTrackCount: 1,
        isMultiAudio: false,
        subtitleLanguages: [],
        subtitleTrackCount: 0,
        isMultiSub: false
    };

    var imp = computeStreamImportance(metrics, {
        preferredLang: "ITA",
        subItaFlag: false,
        providerWeight: 26,
        matchConfidence: "certain",
        matchPenalty: 0
    });

    var epSuffix = type === "tv" ? (" S" + String(season).padStart(2, "0") + "E" + String(episode).padStart(2, "0")) : "";
    return [buildResultEntry("AltadefinizioneStreaming", metrics, imp, false, meta.title || "", epSuffix, picked.url, /\.m3u8/i.test(picked.url) ? "hls" : "mp4", {
        "Referer": baseUrl + "/",
        "User-Agent": USER_AGENT
    })];
}

// --- EasyStreams Addon Bridge (HTTP + Torrent with silent timeout fallback) ---
function getEasyStreamsBaseUrl() {
    var raw = "";
    try {
        if (globalThis.SCRAPER_SETTINGS && globalThis.SCRAPER_SETTINGS.easyStreamsUrl) {
            raw = String(globalThis.SCRAPER_SETTINGS.easyStreamsUrl).trim();
        }
    } catch (e) {}
    if (!raw) raw = DEFAULT_EASYSTREAMS_URL;
    if (!raw) return null;
    return raw.replace(/\/manifest\.json\/?$/i, "").replace(/\/+$/, "");
}

function parseEasyStreamsFlags(text) {
    var langs = [];
    var seen = {};
    var add = function(code) {
        if (code && !seen[code]) { seen[code] = true; langs.push(code); }
    };
    if (/🇮🇹|\bITA\b|\bItalian\b/i.test(text)) add("ITA");
    if (/🇬🇧|🇺🇸|\bENG\b|\bEnglish\b/i.test(text)) add("ENG");
    if (/🇯🇵|\bJPN\b|\bJapanese\b/i.test(text)) add("JPN");
    if (/🇪🇸|\bSPA\b|\bSpanish\b/i.test(text)) add("SPA");
    if (/🇫🇷|\bFRE\b|\bFrench\b/i.test(text)) add("FRE");
    if (/🇩🇪|\bGER\b|\bGerman\b/i.test(text)) add("GER");
    return langs;
}

function parseQualityFromText(text) {
    if (/2160p|\b4K\b|\bUHD\b/i.test(text)) return { h: 2160, label: "4K" };
    if (/1440p/i.test(text)) return { h: 1440, label: "1440p" };
    if (/1080p|\bFHD\b/i.test(text)) return { h: 1080, label: "1080p" };
    if (/720p|\bHD\b/i.test(text)) return { h: 720, label: "720p" };
    if (/480p|\bSD\b/i.test(text)) return { h: 480, label: "480p" };
    return { h: 720, label: "720p" };
}

function formatBytesToSize(bytes) {
    if (!bytes || isNaN(bytes) || bytes <= 0) return null;
    var gb = bytes / (1024 * 1024 * 1024);
    if (gb >= 1) return gb.toFixed(2) + " GB";
    var mb = bytes / (1024 * 1024);
    return mb.toFixed(0) + " MB";
}

function parseSizeToBytes(sizeStr) {
    if (!sizeStr) return 0;
    var m = String(sizeStr).match(/([0-9]+(?:\.[0-9]+)?)\s*(TB|GB|MB|KB)/i);
    if (!m) return 0;
    var val = parseFloat(m[1]);
    var unit = m[2].toUpperCase();
    if (unit === "TB") return val * 1024 * 1024 * 1024 * 1024;
    if (unit === "GB") return val * 1024 * 1024 * 1024;
    if (unit === "MB") return val * 1024 * 1024;
    if (unit === "KB") return val * 1024;
    return 0;
}

function buildMagnetUri(infoHash, title, sources) {
    var uri = "magnet:?xt=urn:btih:" + encodeURIComponent(infoHash);
    if (title) uri += "&dn=" + encodeURIComponent(title);
    if (Array.isArray(sources)) {
        for (var i = 0; i < sources.length; i++) {
            var s = String(sources[i] || "");
            if (s.indexOf("tracker:") === 0) {
                uri += "&tr=" + encodeURIComponent(s.slice(8));
            }
        }
    }
    return uri;
}

function createTimeoutSignal(timeoutMs) {
    if (typeof setTimeout === "function" && typeof clearTimeout === "function" && typeof AbortController !== "undefined") {
        var controller = new AbortController();
        var timer = setTimeout(function() { controller.abort(); }, timeoutMs);
        return {
            signal: controller.signal,
            clear: function() { clearTimeout(timer); }
        };
    }
    return { signal: undefined, clear: function() {} };
}

async function fetchEasyStreamsAddon(tmdbId, type, season, episode, meta) {
    var baseUrl = getEasyStreamsBaseUrl();
    if (!baseUrl) return { http: [], torrent: [] };

    var stremioType = type === "tv" ? "series" : "movie";
    var idPart = (meta && meta.imdbId) ? meta.imdbId : ("tmdb:" + tmdbId);
    if (type === "tv") idPart += ":" + season + ":" + episode;
    var endpoint = baseUrl + "/stream/" + stremioType + "/" + encodeURIComponent(idPart) + ".json";

    var timeoutCtx = createTimeoutSignal(EASYSTREAMS_TIMEOUT_MS);

    var payload = null;
    try {
        var res = await fetch(endpoint, {
            method: "GET",
            headers: { "User-Agent": USER_AGENT, "Accept": "application/json" },
            signal: timeoutCtx.signal
        });
        if (res && res.ok) payload = await res.json();
    } catch (e) {
        return { http: [], torrent: [] };
    } finally {
        timeoutCtx.clear();
    }

    var rawStreams = (payload && Array.isArray(payload.streams)) ? payload.streams : [];
    var httpList = [];
    var torrentList = [];

    for (var i = 0; i < rawStreams.length; i++) {
        var st = rawStreams[i];
        if (!st) continue;

        var rawName = String(st.name || "");
        var rawDesc = String(st.description || st.title || "");
        var combinedText = rawName + "\n" + rawDesc;
        var q = parseQualityFromText(combinedText);
        var langs = parseEasyStreamsFlags(combinedText);
        var isMultiAudio = langs.length > 1;
        var hasIta = langs.indexOf("ITA") !== -1;

        if (st.infoHash) {
            var fname = (st.behaviorHints && st.behaviorHints.filename) || rawDesc.split(/\r?\n/)[0].replace(/^📁\s*/, "") || meta.title || st.infoHash;
            var sizeMatch = rawDesc.match(/💾\s*([0-9.]+\s*(?:GB|MB))/i);
            var sizeStr = sizeMatch ? sizeMatch[1] : formatBytesToSize(st.behaviorHints && st.behaviorHints.videoSize);
            var qualityTagMatch = rawDesc.match(/🎥\s*([^\n📺🎞️]+)/);
            var codecMatch = rawDesc.match(/🎞️\s*([^\n🎧🗣️]+)/);
            var audioMatch = rawDesc.match(/🎧\s*([^\n🗣️💾]+)/);

            var hdrMatch = rawDesc.match(/📺\s*([^\n🎞️🎧🗣️💾]+)/);
            var langShort = hasIta ? "ITA" : (langs[0] || "MULTI");

            var topTitle = [q.label];
            if (sizeStr) topTitle.push(sizeStr);
            topTitle.push(langShort);
            topTitle.push("Torrent");

            var torRow2 = [];
            if (qualityTagMatch) torRow2.push(qualityTagMatch[1].trim());
            if (hdrMatch) torRow2.push(hdrMatch[1].trim());
            if (isMultiAudio) {
                torRow2.push(langs.length > 1 ? ("Multi-Audio (" + langs.join("/") + ")") : "Multi-Audio");
            }

            var torRow3 = [];
            if (codecMatch) torRow3.push(codecMatch[1].trim());
            if (audioMatch) torRow3.push(audioMatch[1].trim());

            var sizeBytes = (st.behaviorHints && st.behaviorHints.videoSize)
                ? Number(st.behaviorHints.videoSize)
                : parseSizeToBytes(sizeStr);
            var torEstimatedMbps = (sizeBytes > 0 && meta && meta.runtime > 0)
                ? ((sizeBytes * 8) / (meta.runtime * 60 * 1000000))
                : null;
            if (torEstimatedMbps && isFinite(torEstimatedMbps) && torEstimatedMbps > 0) {
                torRow3.push("~" + torEstimatedMbps.toFixed(1) + " Mbps");
            }

            var torSubtitle = [];
            if (torRow2.length > 0) torSubtitle.push(torRow2.join(" • "));
            if (torRow3.length > 0) torSubtitle.push(torRow3.join(" • "));

            torrentList.push({
                name: topTitle.join(" • "),
                title: fname,
                url: buildMagnetUri(st.infoHash, fname, st.sources),
                infoHash: st.infoHash,
                quality: q.label,
                _hideQualityInCard: true,
                _sources: Array.isArray(st.sources) ? st.sources : null,
                language: torSubtitle.join("\n"),
                provider: "ItaStream",
                sourceProvider: "Torrent",
                type: "torrent",
                behaviorHints: st.behaviorHints || undefined
            });
        } else if (st.url && /^https?:\/\//i.test(String(st.url))) {
            var provMatch = rawDesc.match(/🔍\s*([^\n📡]+)/) || rawName.match(/^([A-Za-z0-9]+)/);
            var providerLabel = (provMatch ? provMatch[1].trim() : "EasyStreams").replace(/\s*-\s*CDN$/i, "");
            var isSubIta = /\bsub[-_\s]?ita\b/i.test(combinedText) && !hasIta;

            var metrics = {
                maxHeight: q.h,
                qualityLabel: q.label,
                maxBandwidthBps: q.h >= 1080 ? 2200000 : 1400000,
                mbps: null,
                renditionCount: 1,
                audioLanguages: langs.length > 0 ? langs : (isSubIta ? ["JPN"] : ["ITA"]),
                audioTrackCount: langs.length || 1,
                isMultiAudio: isMultiAudio,
                subtitleLanguages: isSubIta ? ["ITA"] : [],
                subtitleTrackCount: isSubIta ? 1 : 0,
                isMultiSub: false
            };

            var imp = computeStreamImportance(metrics, {
                preferredLang: "ITA",
                subItaFlag: isSubIta,
                providerWeight: 20,
                matchConfidence: "certain",
                matchPenalty: 0
            });

            var reqHeaders = (st.behaviorHints && st.behaviorHints.proxyHeaders && st.behaviorHints.proxyHeaders.request) || { "User-Agent": USER_AGENT };
            var epSuffix = type === "tv" ? (" S" + String(season).padStart(2, "0") + "E" + String(episode).padStart(2, "0")) : "";
            httpList.push(buildResultEntry(
                providerLabel,
                metrics,
                imp,
                isSubIta,
                meta.title || "",
                epSuffix,
                st.url,
                /\.m3u8/i.test(st.url) ? "hls" : "mp4",
                reqHeaders
            ));
        }
    }

    return { http: httpList, torrent: torrentList };
}

function normalizeProviderKey(name) {
    return String(name || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

async function fetchTorrentioSeeds(meta, type, season, episode) {
    var seedMap = {};
    if (!meta || !meta.imdbId) return seedMap;

    var stremioType = type === "tv" ? "series" : "movie";
    var idPart = type === "tv" ? (meta.imdbId + ":" + season + ":" + episode) : meta.imdbId;
    var url = "https://torrentio.strem.fun/stream/" + stremioType + "/" + encodeURIComponent(idPart) + ".json";

    var timeoutCtx = createTimeoutSignal(3500);
    try {
        var res = await fetch(url, {
            method: "GET",
            headers: { "User-Agent": USER_AGENT, "Accept": "application/json" },
            signal: timeoutCtx.signal
        });
        if (!res || !res.ok) return seedMap;
        var json = await res.json();
        var streams = (json && Array.isArray(json.streams)) ? json.streams : [];
        for (var i = 0; i < streams.length; i++) {
            var st = streams[i];
            if (!st || !st.infoHash) continue;
            var h = String(st.infoHash).toLowerCase();
            var m = String(st.title || st.description || "").match(/\uD83D\uDC64\s*(\d+)/);
            if (!m) continue;
            var seeds = parseInt(m[1], 10);
            if (!isNaN(seeds) && (seedMap[h] === undefined || seeds > seedMap[h])) {
                seedMap[h] = seeds;
            }
        }
    } catch (e) {
        return seedMap;
    } finally {
        timeoutCtx.clear();
    }
    return seedMap;
}

function bytesToAscii(bytes, start, len) {
    var out = "";
    for (var i = 0; i < len; i++) out += String.fromCharCode(bytes[start + i]);
    return out;
}

function bytesToHex(bytes, start, len) {
    var out = "";
    for (var i = 0; i < len; i++) {
        var hx = bytes[start + i].toString(16);
        out += hx.length === 1 ? ("0" + hx) : hx;
    }
    return out.toLowerCase();
}

function decodeBencodeValue(bytes, state) {
    if (state.pos >= bytes.length) return null;
    var ch = bytes[state.pos];
    if (ch === 105) { // 'i'
        state.pos++;
        var endIdx = state.pos;
        while (endIdx < bytes.length && bytes[endIdx] !== 101) endIdx++;
        var num = parseInt(bytesToAscii(bytes, state.pos, endIdx - state.pos), 10);
        state.pos = endIdx + 1;
        return num;
    }
    if (ch === 108) { // 'l'
        state.pos++;
        var list = [];
        while (state.pos < bytes.length && bytes[state.pos] !== 101) {
            list.push(decodeBencodeValue(bytes, state));
        }
        state.pos++;
        return list;
    }
    if (ch === 100) { // 'd'
        state.pos++;
        var dict = {};
        while (state.pos < bytes.length && bytes[state.pos] !== 101) {
            var keySlice = decodeBencodeValue(bytes, state);
            var val = decodeBencodeValue(bytes, state);
            if (keySlice && typeof keySlice === "object" && keySlice._raw) {
                var keyName = keySlice.len === 20
                    ? bytesToHex(bytes, keySlice.start, 20)
                    : bytesToAscii(bytes, keySlice.start, keySlice.len);
                dict[keyName] = val;
            }
        }
        state.pos++;
        return dict;
    }
    if (ch >= 48 && ch <= 57) {
        var colon = state.pos;
        while (colon < bytes.length && bytes[colon] !== 58) colon++;
        var strLen = parseInt(bytesToAscii(bytes, state.pos, colon - state.pos), 10);
        var start = colon + 1;
        state.pos = start + strLen;
        return { _raw: true, start: start, len: strLen };
    }
    state.pos = bytes.length;
    return null;
}

function parseBencodeScrapeResponse(bytes) {
    var out = {};
    if (!bytes || bytes.length < 10) return out;
    try {
        var root = decodeBencodeValue(bytes, { pos: 0 });
        if (root && root.files && typeof root.files === "object") {
            var keys = Object.keys(root.files);
            for (var i = 0; i < keys.length; i++) {
                var k = keys[i];
                var entry = root.files[k];
                if (k.length === 40 && entry && typeof entry.complete === "number") {
                    out[k] = {
                        seeds: entry.complete,
                        peers: (typeof entry.incomplete === "number" && entry.incomplete >= 0) ? entry.incomplete : null
                    };
                }
            }
        }
    } catch (e) {}
    return out;
}

function encodeInfoHashQuery(hexHash) {
    var out = "";
    for (var i = 0; i < hexHash.length; i += 2) {
        out += "%" + hexHash.slice(i, i + 2).toUpperCase();
    }
    return out;
}

async function fetchHttpTrackerSeeds(torrentList) {
    var seedMap = {};
    if (!Array.isArray(torrentList) || torrentList.length === 0) return seedMap;

    var trackerSet = {};
    var trackers = [];
    var hashQueryParts = [];
    var seenHashes = {};

    for (var i = 0; i < torrentList.length; i++) {
        var tor = torrentList[i];
        var h = String(tor.infoHash || "").toLowerCase();
        if (/^[a-f0-9]{40}$/.test(h) && !seenHashes[h] && hashQueryParts.length < 40) {
            seenHashes[h] = true;
            hashQueryParts.push("info_hash=" + encodeInfoHashQuery(h));
        }
        var srcs = tor._sources;
        if (Array.isArray(srcs)) {
            for (var j = 0; j < srcs.length; j++) {
                var s = String(srcs[j] || "");
                if (s.indexOf("tracker:http://") === 0 || s.indexOf("tracker:https://") === 0) {
                    var trUrl = s.slice(8);
                    if (/\/announce$/i.test(trUrl)) {
                        var scrapeUrl = trUrl.replace(/\/announce$/i, "/scrape");
                        if (!trackerSet[scrapeUrl] && trackers.length < 3) {
                            trackerSet[scrapeUrl] = true;
                            trackers.push(scrapeUrl);
                        }
                    }
                }
            }
        }
    }

    if (hashQueryParts.length === 0 || trackers.length === 0) return seedMap;
    var query = hashQueryParts.join("&");

    var tasks = trackers.map(function(tr) {
        return (async function() {
            var timeoutCtx = createTimeoutSignal(2000);
            try {
                var res = await fetch(tr + "?" + query, {
                    method: "GET",
                    headers: { "User-Agent": USER_AGENT },
                    signal: timeoutCtx.signal
                });
                if (!res || !res.ok || typeof res.arrayBuffer !== "function") return {};
                var buf = await res.arrayBuffer();
                return parseBencodeScrapeResponse(new Uint8Array(buf));
            } catch (e) {
                return {};
            } finally {
                timeoutCtx.clear();
            }
        })();
    });

    var results = await Promise.all(tasks);
    for (var r = 0; r < results.length; r++) {
        var map = results[r] || {};
        var keys = Object.keys(map);
        for (var k = 0; k < keys.length; k++) {
            var hk = keys[k];
            var val = map[hk];
            if (val && typeof val.seeds === "number" && (seedMap[hk] === undefined || val.seeds > seedMap[hk].seeds)) {
                seedMap[hk] = val;
            }
        }
    }
    return seedMap;
}

async function getStreams(tmdbId, mediaType, season, episode) {
    if (!tmdbId) return [];

    var type = normalizeMediaType(mediaType);
    if (type === "tv" && (!season || !episode)) return [];

    try {
        var mode = String(ITASTREAM_MODE || "all").toLowerCase();
        var results = await Promise.all([
            getTmdbMeta(tmdbId, type),
            mode === "torrent" ? Promise.resolve(DEFAULT_HOSTS) : getChannelsConfig()
        ]);
        var meta = results[0];
        var hosts = results[1];
        if (!meta || !meta.title) return [];

        var directTasks = [];
        if (mode === "top") {
            directTasks.push(scrapeStreamingCommunity(hosts.streamingcommunity, tmdbId, type, season, episode, meta));
        } else if (mode === "http" || mode === "all") {
            directTasks.push(scrapeStreamingCommunity(hosts.streamingcommunity, tmdbId, type, season, episode, meta));
            directTasks.push(scrapeVixSrc(hosts.vixsrc, tmdbId, type, season, episode));
            directTasks.push(scrapeAltadefinizioneStreaming(tmdbId, type, season, episode, meta));
            if (meta.isAnimation) {
                directTasks.push(scrapeAnimeUnity(hosts.animeunity, type, season, episode, meta));
                directTasks.push(scrapeAnimeWorld(hosts.animeworld, type, season, episode, meta));
                directTasks.push(scrapeAnimeSaturn(hosts.animesaturn, type, season, episode, meta));
            }
        }

        var addonPromise = fetchEasyStreamsAddon(tmdbId, type, season, episode, meta);
        var torrentioPromise = (mode !== "http" && meta.imdbId)
            ? fetchTorrentioSeeds(meta, type, season, episode)
            : Promise.resolve({});
        var settled = await Promise.allSettled(directTasks);
        var addonData = await addonPromise;

        var httpStreams = [];
        var seenUrls = {};
        var directProviders = {};

        for (var i = 0; i < settled.length; i++) {
            if (settled[i].status === "fulfilled" && Array.isArray(settled[i].value)) {
                for (var j = 0; j < settled[i].value.length; j++) {
                    var item = settled[i].value[j];
                    var baseUrlKey = String(item.url || "").split("?")[0];
                    if (baseUrlKey && !seenUrls[baseUrlKey]) {
                        seenUrls[baseUrlKey] = true;
                        directProviders[normalizeProviderKey(item.sourceProvider || item.provider)] = true;
                        httpStreams.push(item);
                    }
                }
            }
        }

        if (addonData && Array.isArray(addonData.http)) {
            var addonBestByProvider = {};
            var addonNoProv = [];
            for (var k = 0; k < addonData.http.length; k++) {
                var aItem = addonData.http[k];
                var aUrlKey = String(aItem.url || "").split("?")[0];
                var aProvKey = normalizeProviderKey(aItem.sourceProvider || aItem.provider);
                if (directProviders[aProvKey] || (aUrlKey && seenUrls[aUrlKey])) {
                    continue;
                }
                if (aProvKey) {
                    var prev = addonBestByProvider[aProvKey];
                    if (!prev || (aItem.importanceScore || 0) > (prev.importanceScore || 0)) {
                        addonBestByProvider[aProvKey] = aItem;
                    }
                } else {
                    addonNoProv.push(aItem);
                }
            }
            var dedupAddonKeys = Object.keys(addonBestByProvider);
            for (var dk = 0; dk < dedupAddonKeys.length; dk++) {
                var bestItem = addonBestByProvider[dedupAddonKeys[dk]];
                var bestUrlKey = String(bestItem.url || "").split("?")[0];
                if (bestUrlKey) seenUrls[bestUrlKey] = true;
                httpStreams.push(bestItem);
            }
            for (var np = 0; np < addonNoProv.length; np++) {
                var npItem = addonNoProv[np];
                var npUrlKey = String(npItem.url || "").split("?")[0];
                if (npUrlKey) seenUrls[npUrlKey] = true;
                httpStreams.push(npItem);
            }
        }

        httpStreams.sort(function(a, b) {
            var aIsSc = (a.sourceProvider || a.provider) === "StreamingCommunity" ? 1 : 0;
            var bIsSc = (b.sourceProvider || b.provider) === "StreamingCommunity" ? 1 : 0;
            if (aIsSc !== bIsSc) return bIsSc - aIsSc;
            return (b.importanceScore || 0) - (a.importanceScore || 0);
        });

        var rawTorrents = [];
        var seenHashes = {};
        if (addonData && Array.isArray(addonData.torrent)) {
            for (var t = 0; t < addonData.torrent.length; t++) {
                var tor = addonData.torrent[t];
                var hKey = String(tor.infoHash || "").toLowerCase();
                if (hKey && !seenHashes[hKey]) {
                    seenHashes[hKey] = true;
                    rawTorrents.push(tor);
                }
            }
        }

        var torrentStreams = [];
        if (mode !== "http" && rawTorrents.length > 0) {
            var seedResults = await Promise.all([
                torrentioPromise,
                fetchHttpTrackerSeeds(rawTorrents)
            ]);
            var tSeeds = seedResults[0] || {};
            var hSeeds = seedResults[1] || {};

            var totalRaw = rawTorrents.length;
            var hasVerifiedPositive = false;
            for (var ts = 0; ts < totalRaw; ts++) {
                var rTor = rawTorrents[ts];
                var rHash = String(rTor.infoHash || "").toLowerCase();
                var s1 = typeof tSeeds[rHash] === "number" ? tSeeds[rHash] : -1;
                var hEntry = hSeeds[rHash];
                var s2 = (hEntry && typeof hEntry.seeds === "number") ? hEntry.seeds : -1;
                var bestSeeds = (s1 >= 0 || s2 >= 0) ? Math.max(s1, s2) : null;
                var bestPeers = (hEntry && typeof hEntry.peers === "number" && hEntry.peers >= 0) ? hEntry.peers : null;

                if (bestSeeds !== null && bestSeeds <= 0) {
                    continue;
                }
                if (bestSeeds !== null && bestSeeds > 0) {
                    var seedLabel = "\uD83D\uDC64 " + bestSeeds;
                    rTor.language = rTor.language ? (rTor.language + " • " + seedLabel) : seedLabel;
                    rTor._seeds = bestSeeds;
                    rTor.seeders = bestSeeds;
                    if (bestPeers !== null) rTor.peers = bestPeers;
                    hasVerifiedPositive = true;
                } else {
                    rTor._seeds = -1;
                }
                var esRankScore = ((totalRaw - ts) / totalRaw) * 40;
                var seedScore = 10;
                if (rTor._seeds > 0) {
                    var baseSeed = Math.min(60, (Math.log(rTor._seeds + 1) / Math.LN2) * 11.0);
                    var swarmFactor = bestPeers !== null
                        ? (0.25 + 0.75 * (rTor._seeds / (rTor._seeds + bestPeers)))
                        : 0.75;
                    seedScore = Math.min(60, Math.round(baseSeed * swarmFactor));
                }
                rTor._combinedScore = esRankScore + seedScore;
                rTor._origIdx = ts;
                torrentStreams.push(rTor);
            }

            if (hasVerifiedPositive) {
                torrentStreams = torrentStreams.filter(function(item) { return item._seeds > 0; });
            }

            torrentStreams.sort(function(a, b) {
                if (b._combinedScore !== a._combinedScore) return b._combinedScore - a._combinedScore;
                return a._origIdx - b._origIdx;
            });
        } else {
            torrentStreams = rawTorrents;
        }

        function cloneEntry(obj, newProvider, newName) {
            var copy = {};
            var keys = Object.keys(obj);
            for (var ki = 0; ki < keys.length; ki++) copy[keys[ki]] = obj[keys[ki]];
            copy.provider = newProvider;
            copy.name = newName;
            if (copy._hideQualityInCard) {
                delete copy._hideQualityInCard;
            }
            delete copy._sources;
            delete copy._seeds;
            delete copy._combinedScore;
            delete copy._origIdx;
            return copy;
        }

        function zwPrefix(index) {
            var out = "";
            for (var zi = 0; zi <= index; zi++) out += "\u200B";
            return out;
        }

        function decorateStreamUi(entry, sectionId, accentColor, cardStyle, isTop) {
            entry.sectionId = sectionId;
            entry.accentColor = accentColor;
            if (cardStyle) entry.cardStyle = cardStyle;

            var rawName = String(entry.name || "");
            var rawQuality = String(entry.quality || "");
            var rawSize = String(entry.size || "");
            var rawLang = String(entry.language || "");
            var combined = rawName + " " + rawQuality + " " + rawSize + " " + rawLang;

            var resMatch = combined.match(/\b(4K|2160p|1440p|1080p|720p|480p|360p)\b/i);
            var resLabel = resMatch ? (resMatch[1].toUpperCase() === "2160P" ? "4K" : (resMatch[1].toUpperCase() === "4K" ? "4K" : resMatch[1].toLowerCase())) : null;
            var resTag = null;
            if (resLabel === "4K") resTag = "UHD";
            else if (resLabel === "1440p") resTag = "QHD";
            else if (resLabel === "1080p") resTag = "FHD";
            else if (resLabel === "720p") resTag = "HD";
            else if (resLabel === "480p" || resLabel === "360p") resTag = "SD";

            var langTagMatch = rawName.match(/\b(ITA|ENG|SPA|FRE|GER|JPN|MULTI)\b/i)
                || combined.match(/\b(ITA|ENG|MULTI)\b/i);
            var langTag = langTagMatch ? langTagMatch[1].toUpperCase() : null;

            var sizeMatch = (rawSize + " " + rawName).match(/(~?\d+(?:[.,]\d+)?\s*(?:GB|MB))/i);
            var sizeText = sizeMatch ? sizeMatch[1].replace(",", ".") : null;

            var bitrateMatch = combined.match(/(~?\d+(?:[.,]\d+)?)\s*Mbps/i);
            var bitrateText = bitrateMatch ? (bitrateMatch[1].replace(",", ".") + " Mbps") : null;
            var bitrateNum = bitrateMatch ? parseFloat(bitrateMatch[1].replace("~", "").replace(",", ".")) : 0;

            if (!sizeText && bitrateNum > 0 && meta && meta.runtime && meta.runtime > 0) {
                var estGb = (bitrateNum * meta.runtime * 60) / (8 * 1024);
                sizeText = estGb >= 1 ? ("~" + estGb.toFixed(2) + " GB") : ("~" + Math.round(estGb * 1024) + " MB");
            }

            var seeders = typeof entry.seeders === "number" ? entry.seeders : null;
            if (seeders === null) {
                var seedMatch = combined.match(/(?:\uD83D\uDC64|👤)\s*(\d+)/);
                if (seedMatch) seeders = parseInt(seedMatch[1], 10);
            }

            var ripMatch = combined.match(/\b(Blu-?Ray\s*Remux|Remux|Blu-?Ray|WEB-DL|WEBRip|HDRip|HDTV|DVDRip)\b/i);
            var ripTitle = null;
            if (ripMatch) {
                var rUp = ripMatch[1].toUpperCase();
                if (rUp.indexOf("REMUX") >= 0) ripTitle = "Blu-ray Remux";
                else if (rUp.indexOf("BLU") >= 0) ripTitle = "Blu-ray";
                else if (rUp === "WEB-DL") ripTitle = "WEB-DL";
                else if (rUp === "WEBRIP") ripTitle = "WEBRip";
                else ripTitle = ripMatch[1];
            }

            var sourceTitle = entry.sourceProvider ? String(entry.sourceProvider) : null;
            var displayTitle = (sectionId === "torrent" && ripTitle)
                ? ripTitle
                : (sourceTitle || ripTitle || rawName
                    .replace(/^(?:4K|2160p|1440p|1080p|720p|480p|360p)\s*[•|·-]\s*/i, "")
                    .replace(/(~?\d+(?:[.,]\d+)?\s*(?:GB|MB))\s*[•|·-]?\s*/gi, "")
                    .replace(/\b(?:ITA|ENG|Torrent)\b/gi, "")
                    .replace(/[•|·-]+\s*[•|·-]+/g, "•")
                    .replace(/^[•|·\s-]+|[•|·\s-]+$/g, "")
                    .trim() || "Stream");

            var audioSubMatch = combined.match(/(Multi-Audio\s*\([^)]+\)|Dual\s*Audio\s*\([^)]+\)|Audio\s+[A-Z/]+)/i);
            var cleanSubtitle = audioSubMatch ? audioSubMatch[1] : null;

            var badges = [];
            function addBadge(label, icon) {
                if (!label || badges.length >= 6) return;
                for (var bi = 0; bi < badges.length; bi++) {
                    if (badges[bi].label.toLowerCase() === label.toLowerCase()) return;
                }
                badges.push({ label: label, icon: icon || "NONE" });
            }

            if (/\bHLS\b/i.test(combined)) addBadge("HLS", "DIRECT");
            var subMatch = combined.match(/(Multi-Sub\s*\(\d+\)|Sub\s*ITA)/i);
            if (subMatch) addBadge(subMatch[1], "SUBTITLES");
            if (/\b10-?bit\b/i.test(combined)) addBadge("10-bit", "NONE");
            if (/\bHDR10\+/i.test(combined)) addBadge("HDR10+", "HDR");
            else if (/\bHDR\b/i.test(combined)) addBadge("HDR", "HDR");
            if (/\b(DV|Dolby\s*Vision)\b/i.test(combined)) addBadge("Dolby Vision", "HDR");
            if (/\bIMAX\b/i.test(combined)) addBadge("IMAX", "NONE");
            if (/\b(HEVC|H\.?265|x265)\b/i.test(combined)) addBadge("HEVC", "NONE");
            else if (/\bAV1\b/i.test(combined)) addBadge("AV1", "NONE");
            else if (/\b(AVC|H\.?264|x264)\b/i.test(combined)) addBadge("AVC", "NONE");
            if (/\bAtmos\b/i.test(combined)) addBadge("Dolby Atmos", "AUDIO");
            else if (/\b(DD\+|E-AC-?3)\b/i.test(combined)) addBadge("Dolby Digital+", "AUDIO");
            else if (/\b(DD|AC-?3)\b/i.test(combined)) addBadge("Dolby Digital", "AUDIO");
            if (/\bDTS-HD\s*MA\b/i.test(combined)) addBadge("DTS-HD MA", "AUDIO");
            else if (/\bDTS:X\b/i.test(combined)) addBadge("DTS:X", "AUDIO");
            else if (/\bDTS\b/i.test(combined)) addBadge("DTS", "AUDIO");

            var isTorrent = !!entry.infoHash || sectionId === "torrent";
            var transport = isTorrent ? "torrent" : (/\bHLS\b/i.test(combined) || /\.m3u8/i.test(String(entry.url || "")) ? "hls" : "http");
            var sourceId = normalizeProviderKey(entry.sourceProvider || entry.provider || displayTitle);
            var peersCount = typeof entry.peers === "number" ? entry.peers : null;
            var releaseGroupMatch = rawName.match(/-([A-Za-z0-9]{2,16})(?:\s*\[.*\]|\s*$)/);
            var releaseGroup = releaseGroupMatch ? releaseGroupMatch[1] : null;
            var isSeasonPack = isTorrent && (mediaType === "tv" || mediaType === "series") &&
                /\b(?:S\d{1,2}(?!E\d)|season\s*\d+|stagione\s*\d+|complete|completa|pack)\b/i.test(rawName) &&
                !/\bS?\d{0,2}E\d{1,2}\b/i.test(rawName);
            var hashPrefix = String(entry.infoHash || "").toLowerCase().slice(0, 12);
            var bingeGroup = isTorrent
                ? (isSeasonPack && hashPrefix
                    ? ("itastream:torrent:pack:" + hashPrefix)
                    : ("itastream:torrent:" + (releaseGroup ? releaseGroup.toLowerCase() : hashPrefix) + ":" + (resLabel || "any") + ":" + (langTag || "ITA")))
                : ("itastream:http:" + (sourceId || "direct") + ":" + (langTag || "ITA"));

            entry.name = displayTitle;
            entry.quality = cleanSubtitle || "";
            entry.size = "";
            entry.language = "";
            entry.bingeGroup = bingeGroup;
            entry.behaviorHints = entry.behaviorHints || {};
            entry.behaviorHints.bingeGroup = bingeGroup;
            entry.cardMeta = {
                resolution: resLabel,
                resolutionTag: resTag,
                languageTag: langTag,
                sizeText: sizeText,
                bitrateText: bitrateText,
                seeders: seeders,
                peers: peersCount,
                transport: transport,
                sourceId: sourceId,
                seasonPack: isSeasonPack
            };
            entry.badges = badges;
            return entry;
        }

        var finalOutput = [];
        var scFirst = null;
        for (var si = 0; si < httpStreams.length; si++) {
            if ((httpStreams[si].sourceProvider || "") === "StreamingCommunity") {
                scFirst = httpStreams[si];
                break;
            }
        }

        if (mode === "top" || mode === "all") {
            var topHttp = scFirst || (httpStreams.length > 0 ? httpStreams[0] : null);
            if (topHttp) {
                var topScName = mode === "all" ? topHttp.name : (zwPrefix(0) + topHttp.name);
                finalOutput.push(decorateStreamUi(cloneEntry(topHttp, "ItaStream", topScName), "top", "#F59E0B", "DETAILED", true));
            }
            if (torrentStreams.length > 0) {
                var firstTor = torrentStreams[0];
                var topTorName = mode === "all" ? firstTor.name : (zwPrefix(1) + firstTor.name);
                finalOutput.push(decorateStreamUi(cloneEntry(firstTor, "ItaStream", topTorName), "top", "#F59E0B", "DETAILED", true));
            }
        }

        if (mode === "torrent" || mode === "all") {
            for (var ti = 0; ti < torrentStreams.length; ti++) {
                var tName = mode === "torrent"
                    ? zwPrefix(ti) + torrentStreams[ti].name.replace(/\s*•\s*Torrent$/i, "")
                    : torrentStreams[ti].name;
                finalOutput.push(decorateStreamUi(cloneEntry(torrentStreams[ti], "ItaStream", tName), "torrent", "#6366F1", "DETAILED", false));
            }
        }

        if (mode === "http" || mode === "all") {
            for (var hi = 0; hi < httpStreams.length; hi++) {
                var hName = mode === "http" ? (zwPrefix(hi) + httpStreams[hi].name) : httpStreams[hi].name;
                finalOutput.push(decorateStreamUi(cloneEntry(httpStreams[hi], "ItaStream", hName), "http", "#10B981", "COMPACT", false));
            }
        }

        if (mode === "all") {
            return {
                streams: finalOutput,
                presentation: {
                    sortMode: "PRESERVE_PLUGIN_ORDER",
                    cardStyle: "DETAILED",
                    accentColor: "#2563EB",
                    sections: [
                        { id: "top", title: "Top", accentColor: "#F59E0B" },
                        { id: "torrent", title: "Torrent", accentColor: "#6366F1" },
                        { id: "http", title: "HTTP", accentColor: "#10B981" }
                    ]
                }
            };
        }

        return finalOutput;
    } catch (err) {
        console.error("[Stream4Me] Aggregation failed:", err && err.message ? err.message : err);
        return [];
    }
}

if (typeof module !== "undefined" && module.exports) {
    module.exports = {
        getStreams: getStreams,
        parseM3u8Metadata: parseM3u8Metadata,
        computeStreamImportance: computeStreamImportance
    };
} else {
    globalThis.getStreams = getStreams;
}
