/*
 * NuvioTV local plugin for StreamingCommunity (Stream4Me logic).
 * Target runtime: NuvioTV QuickJS environment (fetch, cheerio, URL, TMDB_API_KEY).
 */

var CHANNELS_JSON_URL = "https://raw.githubusercontent.com/Stream4me/addon/master/channels.json";
var DEFAULT_SC_HOST = "https://streamingcommunityz.mov";
var DEFAULT_SCWS_HOST = "https://vixcloud.cc";
var USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

var ISO_LANG_MAP = {
    "ita": "ITA",
    "it": "ITA",
    "eng": "ENG",
    "en": "ENG",
    "spa": "SPA",
    "es": "SPA",
    "fre": "FRE",
    "fra": "FRE",
    "fr": "FRE",
    "ger": "GER",
    "deu": "GER",
    "de": "GER",
    "por": "POR",
    "pt": "POR",
    "jpn": "JPN",
    "ja": "JPN",
    "rus": "RUS",
    "ru": "RUS",
    "ukr": "UKR",
    "uk": "UKR",
    "dut": "DUT",
    "nld": "DUT",
    "nl": "DUT",
    "gre": "GRE",
    "ell": "GRE",
    "el": "GRE"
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
        .replace(/&apos;/g, "'")
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">");
}

function normalizeText(text) {
    if (!text) return "";
    return String(text)
        .toLowerCase()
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
    var jaccard = union > 0 ? common / union : 0;
    if (na.indexOf(nb) !== -1 || nb.indexOf(na) !== -1) {
        return Math.max(jaccard, 0.75);
    }
    return jaccard;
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
    if (t === "series" || t === "tvshow" || t === "show" || t === "tv") {
        return "tv";
    }
    return "movie";
}

function extractDataPage(html) {
    if (!html) return null;
    try {
        if (typeof cheerio !== "undefined" && cheerio && typeof cheerio.load === "function") {
            var $ = cheerio.load(html);
            var attr = $("[data-page]").first().attr("data-page");
            if (attr) {
                return JSON.parse(attr);
            }
        }
    } catch (e) {
        console.warn("[StreamingCommunity] cheerio data-page parse failed:", e.message || e);
    }

    var match = html.match(/data-page="([^"]+)"/);
    if (!match || !match[1]) return null;
    try {
        return JSON.parse(decodeHtmlEntities(match[1]));
    } catch (e2) {
        console.error("[StreamingCommunity] regex data-page JSON parse failed:", e2.message || e2);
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
        for (var i = 0; i < keys.length; i++) {
            headers[keys[i]] = extraHeaders[keys[i]];
        }
    }
    var res = await fetch(url, { method: "GET", headers: headers });
    if (!res || !res.ok) {
        throw new Error("HTTP " + (res ? res.status : 0) + " for " + url);
    }
    return await res.text();
}

async function fetchJson(url, extraHeaders) {
    var headers = {
        "User-Agent": USER_AGENT,
        "Accept": "application/json"
    };
    if (extraHeaders) {
        var keys = Object.keys(extraHeaders);
        for (var i = 0; i < keys.length; i++) {
            headers[keys[i]] = extraHeaders[keys[i]];
        }
    }
    var res = await fetch(url, { method: "GET", headers: headers });
    if (!res || !res.ok) {
        throw new Error("HTTP " + (res ? res.status : 0) + " for " + url);
    }
    return await res.json();
}

async function getStreamingCommunityHost() {
    try {
        var channels = await fetchJson(CHANNELS_JSON_URL);
        var host = channels && channels.direct && channels.direct.streamingcommunity;
        if (host && typeof host === "string") {
            return host.replace(/\/+$/, "");
        }
    } catch (e) {
        console.warn("[StreamingCommunity] channels.json fetch failed, using fallback:", e.message || e);
    }
    return DEFAULT_SC_HOST;
}

async function getTmdbMeta(tmdbId, mediaType) {
    var apiKey = (typeof TMDB_API_KEY !== "undefined" && TMDB_API_KEY)
        ? TMDB_API_KEY
        : (globalThis.SCRAPER_SETTINGS && globalThis.SCRAPER_SETTINGS.tmdbApiKey) || "";

    if (!apiKey) {
        console.error("[StreamingCommunity] TMDB_API_KEY is not available in runtime.");
        return null;
    }

    var endpoint = mediaType === "tv" ? "tv" : "movie";
    var url = "https://api.themoviedb.org/3/" + endpoint + "/" + encodeURIComponent(String(tmdbId)) +
        "?api_key=" + encodeURIComponent(apiKey) + "&language=it-IT";
    var data = await fetchJson(url);
    if (!data) return null;

    return {
        tmdbId: Number(tmdbId),
        title: data.title || data.name || "",
        originalTitle: data.original_title || data.original_name || "",
        year: extractYear(data)
    };
}

function scoreCandidate(item, meta, mediaType) {
    var score = 0;
    var name = item.name || "";
    var sim = titleSimilarity(meta.title, name);
    if (meta.originalTitle) {
        sim = Math.max(sim, titleSimilarity(meta.originalTitle, name));
    }
    score += sim * 50;

    var itemType = String(item.type || "").toLowerCase();
    if (itemType) {
        score += (itemType === mediaType) ? 20 : -40;
    }

    var itemYear = extractYear(item);
    if (meta.year && itemYear) {
        var diff = Math.abs(meta.year - itemYear);
        if (diff === 0) score += 25;
        else if (diff === 1) score += 12;
        else score -= Math.min(diff * 5, 30);
    }
    return score;
}

async function searchCandidates(host, queryText) {
    var url = host + "/it/search?q=" + encodeURIComponent(queryText);
    var html = await fetchText(url, { "Referer": host + "/" });
    var page = extractDataPage(html);
    if (!page || !page.props || !Array.isArray(page.props.titles)) {
        return [];
    }
    return page.props.titles;
}

async function findExactTitle(host, tmdbId, mediaType, meta) {
    var rawCandidates = await searchCandidates(host, meta.title);
    if ((!rawCandidates || rawCandidates.length === 0) && meta.originalTitle && meta.originalTitle !== meta.title) {
        rawCandidates = await searchCandidates(host, meta.originalTitle);
    }
    if (!rawCandidates || rawCandidates.length === 0) {
        return null;
    }

    var scored = rawCandidates.map(function(item) {
        return { item: item, score: scoreCandidate(item, meta, mediaType) };
    }).sort(function(a, b) {
        return b.score - a.score;
    });

    var bestFallback = null;
    var limit = Math.min(scored.length, 5);
    for (var i = 0; i < limit; i++) {
        var cand = scored[i].item;
        var slug = cand.slug || "x";
        var detailUrl = host + "/it/titles/" + cand.id + "-" + slug;
        try {
            var html = await fetchText(detailUrl, { "Referer": host + "/" });
            var page = extractDataPage(html);
            var detail = page && page.props && page.props.title;
            if (!detail) continue;

            if (detail.tmdb_id !== undefined && detail.tmdb_id !== null && Number(detail.tmdb_id) === Number(tmdbId)) {
                return { item: cand, detail: detail, exactTmdb: true };
            }

            if (!bestFallback && scored[i].score >= 60) {
                bestFallback = { item: cand, detail: detail, exactTmdb: false };
            }
        } catch (e) {
            console.warn("[StreamingCommunity] detail fetch failed for " + detailUrl + ":", e.message || e);
        }
    }

    return bestFallback;
}

async function resolveEpisodeId(host, titleId, slug, season, episode) {
    var seasonUrl = host + "/it/titles/" + titleId + "-" + (slug || "x") + "/season-" + season;
    var html = await fetchText(seasonUrl, { "Referer": host + "/" });
    var page = extractDataPage(html);
    var episodes = page && page.props && page.props.loadedSeason && page.props.loadedSeason.episodes;
    if (!Array.isArray(episodes)) return null;

    for (var i = 0; i < episodes.length; i++) {
        if (Number(episodes[i].number) === Number(episode)) {
            return episodes[i].id;
        }
    }
    return null;
}

function extractEmbedUrl(iframeHtml) {
    var page = extractDataPage(iframeHtml);
    if (page && page.props) {
        var props = page.props;
        var scwsUrl = (props.scws_url || DEFAULT_SCWS_HOST).replace(/\/+$/, "");
        if (props.embedUrl) {
            if (props.embedUrl.indexOf("//") === 0) return "https:" + props.embedUrl;
            if (props.embedUrl.indexOf("/") === 0) return scwsUrl + props.embedUrl;
            return props.embedUrl;
        }
        if (props.video && props.video.scws_id) {
            return scwsUrl + "/embed/" + props.video.scws_id + "?canPlayFHD=1&skin=animeunity2";
        }
    }

    var iframeMatch = iframeHtml.match(/<iframe[^>]+src="([^"]+)"/i) || iframeHtml.match(/embed_url="([^"]+)"/i);
    if (iframeMatch && iframeMatch[1]) {
        return decodeHtmlEntities(iframeMatch[1]);
    }
    return null;
}

function parseMasterPlaylistParams(paramsBlock) {
    var out = {};
    if (!paramsBlock) return out;
    var pairRegex = /['"]([a-zA-Z0-9_]+)['"]\s*:\s*(?:'([^']*)'|"([^"]*)"|([0-9]+))/g;
    var m;
    while ((m = pairRegex.exec(paramsBlock)) !== null) {
        var val = m[2] !== undefined ? m[2] : (m[3] !== undefined ? m[3] : m[4]);
        out[m[1]] = val;
    }
    return out;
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
                var mediaType = String(mediaAttrs.TYPE || "").toUpperCase();
                var langCode = normalizeLangCode(mediaAttrs.LANGUAGE || mediaAttrs.NAME);

                if (mediaType === "AUDIO") {
                    audioTrackCount++;
                    pushUnique(audioLanguages, audioSeen, langCode);
                } else if (mediaType === "SUBTITLES") {
                    subtitleTrackCount++;
                    pushUnique(subtitleLanguages, subtitleSeen, langCode);
                }
            } else if (line.indexOf("#EXT-X-STREAM-INF:") === 0) {
                renditionCount++;
                var streamAttrs = parseM3u8Attributes(line.slice(18));
                var bw = parseInt(streamAttrs.BANDWIDTH || "0", 10);
                if (!isNaN(bw) && bw > maxBandwidthBps) {
                    maxBandwidthBps = bw;
                }
                if (streamAttrs.RESOLUTION) {
                    var resParts = streamAttrs.RESOLUTION.split("x");
                    var h = parseInt(resParts[1] || "0", 10);
                    if (!isNaN(h) && h > maxHeight) {
                        maxHeight = h;
                    }
                }
            }
        }
    }

    if (maxHeight <= 0) {
        maxHeight = fallbackCanPlayFHD ? 1080 : 720;
    }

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
 * Weighted stream importance scorer (0-1000 scale).
 * Evaluates language alignment, video resolution, bitrate, multi-audio,
 * multi-subtitle coverage, adaptive HLS support, and provider reliability.
 */
function computeStreamImportance(metrics, options) {
    var opts = options || {};
    var preferredLang = normalizeLangCode(opts.preferredLang || "ITA");
    var providerWeight = typeof opts.providerWeight === "number" ? opts.providerWeight : 30;
    var subItaFlag = !!opts.subItaFlag;

    var hasPreferredAudio = metrics.audioLanguages.length > 0
        ? metrics.audioLanguages.indexOf(preferredLang) !== -1
        : !subItaFlag;
    var hasPreferredSub = metrics.subtitleLanguages.indexOf(preferredLang) !== -1 || subItaFlag;

    var languageScore = hasPreferredAudio ? 400 : (hasPreferredSub ? 180 : 0);

    var h = metrics.maxHeight || 0;
    var resolutionScore = h >= 2160 ? 300 :
        h >= 1080 ? 240 :
        h >= 720 ? 160 :
        h >= 480 ? 80 : 30;

    var mbps = metrics.maxBandwidthBps > 0 ? (metrics.maxBandwidthBps / 1000000) : 0;
    var bitrateScore = Math.min(100, Math.round(mbps * 15));

    var multiAudioScore = metrics.isMultiAudio
        ? 40 + Math.min(30, Math.max(0, metrics.audioLanguages.length - 1) * 15)
        : 0;

    var subtitleScore = (hasPreferredSub ? 30 : 0) +
        (metrics.isMultiSub ? 20 + Math.min(20, Math.max(0, metrics.subtitleLanguages.length - 1) * 4) : 0);

    var streamTechScore = (metrics.renditionCount > 1 ? 30 : 15) + Math.min(30, Math.max(0, providerWeight));

    var total = languageScore + resolutionScore + bitrateScore + multiAudioScore + subtitleScore + streamTechScore;

    return {
        score: total,
        hasPreferredAudio: hasPreferredAudio,
        hasPreferredSub: hasPreferredSub,
        breakdown: {
            language: languageScore,
            resolution: resolutionScore,
            bitrate: bitrateScore,
            multiAudio: multiAudioScore,
            subtitles: subtitleScore,
            streamTech: streamTechScore
        }
    };
}

async function resolveVixcloudPlaylist(host, iframeUrl) {
    var iframeHtml = await fetchText(iframeUrl, { "Referer": host + "/" });
    var embedUrl = extractEmbedUrl(iframeHtml);
    if (!embedUrl) {
        throw new Error("Embed URL not found in " + iframeUrl);
    }

    var embedHtml = await fetchText(embedUrl, { "Referer": iframeUrl });
    var mpMatch = embedHtml.match(/window\.masterPlaylist\s*=\s*\{[\s\S]*?params\s*:\s*\{([\s\S]*?)\}\s*,\s*url\s*:\s*['"]([^'"]+)['"][\s\S]*?window\.canPlayFHD\s*=\s*(true|false)/);
    if (!mpMatch) {
        throw new Error("window.masterPlaylist not found in " + embedUrl);
    }

    var params = parseMasterPlaylistParams(mpMatch[1]);
    var basePlaylistUrl = mpMatch[2];
    var canPlayFHD = mpMatch[3] === "true";

    if (canPlayFHD) {
        params.h = "1";
    }

    var parsedEmbed = new URL(embedUrl);
    if (parsedEmbed.searchParams && parsedEmbed.searchParams.has("b")) {
        params.b = "1";
    }

    var parsedPlaylist = new URL(basePlaylistUrl);
    var merged = {};
    if (parsedPlaylist.searchParams) {
        parsedPlaylist.searchParams.forEach(function(value, key) {
            merged[key] = value;
        });
    }
    var pKeys = Object.keys(params);
    for (var i = 0; i < pKeys.length; i++) {
        merged[pKeys[i]] = params[pKeys[i]];
    }

    var qs = new URLSearchParams(merged).toString();
    var finalUrl = parsedPlaylist.origin + parsedPlaylist.pathname + (qs ? "?" + qs : "");

    var m3u8Text = "";
    try {
        m3u8Text = await fetchText(finalUrl, { "Referer": parsedEmbed.origin + "/" });
    } catch (e) {
        console.warn("[StreamingCommunity] Master playlist inspection failed:", e.message || e);
    }

    var metrics = parseM3u8Metadata(m3u8Text, canPlayFHD);

    return {
        url: finalUrl,
        canPlayFHD: canPlayFHD,
        embedOrigin: parsedEmbed.origin,
        metrics: metrics
    };
}

function formatStreamLabels(metrics, importance, isSubIta, displayName, epSuffix) {
    var primaryLang = importance.hasPreferredAudio ? "ITA" : (isSubIta ? "Sub-ITA" : (metrics.audioLanguages[0] || "UNK"));

    var nameTags = [primaryLang];
    if (metrics.isMultiAudio) nameTags.push("Multi-Audio");
    if (metrics.isMultiSub) nameTags.push("Multi-Sub");

    var langDetails = [primaryLang];
    if (metrics.isMultiAudio && metrics.audioLanguages.length > 0) {
        langDetails.push("Multi-Audio (" + metrics.audioLanguages.join("/") + ")");
    }
    if (metrics.isMultiSub) {
        langDetails.push("Multi-Sub (" + metrics.subtitleTrackCount + ")");
    } else if (metrics.subtitleTrackCount === 1 && metrics.subtitleLanguages.length > 0) {
        langDetails.push("Sub " + metrics.subtitleLanguages[0]);
    }
    if (metrics.mbps) {
        langDetails.push(metrics.mbps + " Mbps");
    }

    var titleParts = [metrics.qualityLabel];
    if (metrics.mbps) titleParts.push(metrics.mbps + " Mbps");
    if (metrics.audioLanguages.length > 0) titleParts.push("Audio: " + metrics.audioLanguages.join("/"));
    if (metrics.subtitleTrackCount > 0) titleParts.push("Sub: " + metrics.subtitleTrackCount);
    titleParts.push("Score: " + importance.score);

    return {
        name: "StreamingCommunity [" + nameTags.join(" • ") + "]",
        title: displayName + epSuffix + " (" + titleParts.join(" | ") + ")",
        language: langDetails.join(" • ")
    };
}

async function getStreams(tmdbId, mediaType, season, episode) {
    if (!tmdbId) return [];

    var type = normalizeMediaType(mediaType);
    if (type === "tv" && (!season || !episode)) {
        console.warn("[StreamingCommunity] Missing season/episode for TV content.");
        return [];
    }

    try {
        var meta = await getTmdbMeta(tmdbId, type);
        if (!meta || !meta.title) {
            console.warn("[StreamingCommunity] TMDB metadata not found for tmdbId=" + tmdbId);
            return [];
        }

        var host = await getStreamingCommunityHost();
        var match = await findExactTitle(host, tmdbId, type, meta);
        if (!match) {
            console.log("[StreamingCommunity] No matching title found for " + meta.title + " (" + tmdbId + ")");
            return [];
        }

        var titleId = match.item.id;
        var slug = (match.detail && match.detail.slug) || match.item.slug || "x";
        var iframeUrl;
        if (type === "tv") {
            var episodeId = await resolveEpisodeId(host, titleId, slug, season, episode);
            if (!episodeId) {
                console.log("[StreamingCommunity] Episode not found: S" + season + "E" + episode);
                return [];
            }
            iframeUrl = host + "/it/iframe/" + titleId + "?episode_id=" + episodeId;
        } else {
            iframeUrl = host + "/it/iframe/" + titleId;
        }

        var stream = await resolveVixcloudPlaylist(host, iframeUrl);
        var isSubIta = Number(match.item.sub_ita || 0) === 1;
        var displayName = (match.detail && match.detail.name) || match.item.name || meta.title;
        var epSuffix = type === "tv" ? (" S" + String(season).padStart(2, "0") + "E" + String(episode).padStart(2, "0")) : "";

        var importance = computeStreamImportance(stream.metrics, {
            preferredLang: "ITA",
            subItaFlag: isSubIta,
            providerWeight: 30
        });

        var labels = formatStreamLabels(stream.metrics, importance, isSubIta, displayName, epSuffix);

        var results = [
            {
                name: labels.name,
                title: labels.title,
                url: stream.url,
                quality: stream.metrics.qualityLabel,
                language: labels.language,
                provider: "StreamingCommunity",
                type: "hls",
                importanceScore: importance.score,
                headers: {
                    "Referer": stream.embedOrigin + "/",
                    "User-Agent": USER_AGENT
                }
            }
        ];

        results.sort(function(a, b) {
            return (b.importanceScore || 0) - (a.importanceScore || 0);
        });

        return results;
    } catch (err) {
        console.error("[StreamingCommunity] Stream resolution failed:", err && err.message ? err.message : err);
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
