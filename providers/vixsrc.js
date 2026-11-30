/*
 * NuvioTV local plugin for VixSrc (Stream4Me logic).
 * Target runtime: NuvioTV QuickJS environment (fetch, URL, URLSearchParams, TMDB_API_KEY).
 */

var CHANNELS_JSON_URL = "https://raw.githubusercontent.com/Stream4me/addon/master/channels.json";
var DEFAULT_VIXSRC_HOST = "https://vixsrc.to";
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

function normalizeMediaType(mediaType) {
    var t = String(mediaType || "movie").toLowerCase().trim();
    if (t === "series" || t === "tvshow" || t === "show" || t === "tv") {
        return "tv";
    }
    return "movie";
}

function decodeJsonEscapedUrl(raw) {
    if (!raw) return "";
    try {
        return JSON.parse('"' + raw.replace(/"/g, '\\"') + '"');
    } catch (e) {
        return raw.replace(/\\\//g, "/").replace(/\\u0026/g, "&");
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

async function getVixSrcHost() {
    try {
        var channels = await fetchJson(CHANNELS_JSON_URL);
        var host = channels && channels.direct && channels.direct.vixsrc;
        if (host && typeof host === "string") {
            return host.replace(/\/+$/, "");
        }
    } catch (e) {
        console.warn("[VixSrc] channels.json fetch failed, using fallback:", e.message || e);
    }
    return DEFAULT_VIXSRC_HOST;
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

function computeStreamImportance(metrics, options) {
    var opts = options || {};
    var preferredLang = normalizeLangCode(opts.preferredLang || "ITA");
    var providerWeight = typeof opts.providerWeight === "number" ? opts.providerWeight : 25;

    var hasPreferredAudio = metrics.audioLanguages.length > 0
        ? metrics.audioLanguages.indexOf(preferredLang) !== -1
        : true;
    var hasPreferredSub = metrics.subtitleLanguages.indexOf(preferredLang) !== -1;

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
        hasPreferredSub: hasPreferredSub
    };
}

function resolveRelativeUrl(baseUrl, target) {
    if (!target) return target;
    if (/^https?:\/\//i.test(target)) return target;
    if (target.indexOf("//") === 0) return "https:" + target;
    var parsed = new URL(baseUrl);
    if (target.charAt(0) === "/") return parsed.origin + target;
    return parsed.origin + "/" + target;
}

function extractInertiaVersion(html) {
    var m = html.match(/data-page="(\{[\s\S]+?\})"/);
    if (!m) return null;
    try {
        var payload = JSON.parse(m[1].replace(/&quot;/g, '"'));
        return payload.version || null;
    } catch (e) {
        return null;
    }
}

async function resolveVixSrcStream(host, tmdbId, type, season, episode) {
    var pageUrl = type === "tv"
        ? host + "/tv/" + encodeURIComponent(String(tmdbId)) + "/" + season + "/" + episode
        : host + "/movie/" + encodeURIComponent(String(tmdbId));
    var apiUrl = type === "tv"
        ? host + "/api/tv/" + encodeURIComponent(String(tmdbId)) + "/" + season + "/" + episode
        : host + "/api/movie/" + encodeURIComponent(String(tmdbId));

    var baseHeaders = {
        "Referer": host + "/",
        "Origin": host
    };

    var targetUrl = pageUrl;
    try {
        var apiJson = await fetchJson(apiUrl, baseHeaders);
        if (apiJson && apiJson.src) {
            targetUrl = resolveRelativeUrl(host + "/", apiJson.src);
        }
    } catch (e) {
        // Fallback directly to pageUrl
    }

    var wpData = await fetchText(targetUrl, baseHeaders);
    var tokenMatch = wpData.match(/['"]token['"]\s*:\s*['"](\w+)['"]/);
    var token = tokenMatch ? tokenMatch[1] : null;

    if (!token) {
        var currentHtml = wpData;
        var currentUrl = targetUrl;
        for (var level = 0; level < 3; level++) {
            var iframeMatch = currentHtml.match(/<iframe[^>]+src=['"]([^'"]+)['"]/i);
            if (!iframeMatch) break;

            var iframeUrl = resolveRelativeUrl(currentUrl, iframeMatch[1]);
            var nextHeaders = { "Referer": currentUrl, "Origin": host };
            var inertiaVer = extractInertiaVersion(currentHtml);
            if (inertiaVer) {
                nextHeaders["X-Inertia"] = "true";
                nextHeaders["X-Inertia-Version"] = inertiaVer;
            }

            var iframeHtml = await fetchText(iframeUrl, nextHeaders);
            var nextToken = iframeHtml.match(/['"]token['"]\s*:\s*['"](\w+)['"]/);
            if (nextToken) {
                token = nextToken[1];
                wpData = iframeHtml;
                break;
            }
            currentHtml = iframeHtml;
            currentUrl = iframeUrl;
        }
    }

    if (!token) {
        throw new Error("Playlist token not found for " + targetUrl);
    }

    var urlMatch = wpData.match(/['"]url['"]\s*:\s*['"]([^'"]+)['"]/);
    if (!urlMatch) {
        throw new Error("Playlist URL not found for " + targetUrl);
    }

    var rawUrl = decodeJsonEscapedUrl(urlMatch[1]).replace(/(\/playlist\/[^/?#]+?)(?:\.m3u8)?(?=[?#]|$)/, "$1.m3u8");
    var parsedPlaylist = new URL(rawUrl);
    var params = {};
    if (parsedPlaylist.searchParams) {
        parsedPlaylist.searchParams.forEach(function(value, key) {
            params[key] = value;
        });
    }
    params.token = token;

    var expiresMatch = wpData.match(/['"]expires['"]\s*:\s*['"](\d+)['"]/);
    if (expiresMatch) params.expires = expiresMatch[1];

    var canPlayFHD = /"canPlayFHD"\s*:\s*true|canPlayFHD\s*=\s*true/.test(wpData);
    if (canPlayFHD) params.h = "1";
    if (!params.lang) params.lang = "it";

    var qs = new URLSearchParams(params).toString();
    var finalUrl = parsedPlaylist.origin + parsedPlaylist.pathname + (qs ? "?" + qs : "");

    var m3u8Text = "";
    try {
        m3u8Text = await fetchText(finalUrl, { "Referer": host + "/", "Origin": host });
    } catch (e) {
        console.warn("[VixSrc] Master playlist inspection failed:", e.message || e);
    }

    var metrics = parseM3u8Metadata(m3u8Text, canPlayFHD);
    return {
        url: finalUrl,
        canPlayFHD: canPlayFHD,
        metrics: metrics
    };
}

async function getStreams(tmdbId, mediaType, season, episode) {
    if (!tmdbId) return [];

    var type = normalizeMediaType(mediaType);
    if (type === "tv" && (!season || !episode)) {
        console.warn("[VixSrc] Missing season/episode for TV content.");
        return [];
    }

    try {
        var host = await getVixSrcHost();
        var stream = await resolveVixSrcStream(host, tmdbId, type, season, episode);
        var metrics = stream.metrics;
        var importance = computeStreamImportance(metrics, {
            preferredLang: "ITA",
            providerWeight: 28
        });

        var primaryLang = importance.hasPreferredAudio ? "ITA" : (metrics.audioLanguages[0] || "UNK");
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

        var epSuffix = type === "tv" ? ("S" + String(season).padStart(2, "0") + "E" + String(episode).padStart(2, "0") + " | ") : "";
        var titleParts = [metrics.qualityLabel];
        if (metrics.mbps) titleParts.push(metrics.mbps + " Mbps");
        if (metrics.audioLanguages.length > 0) titleParts.push("Audio: " + metrics.audioLanguages.join("/"));
        if (metrics.subtitleTrackCount > 0) titleParts.push("Sub: " + metrics.subtitleTrackCount);
        titleParts.push("Score: " + importance.score);

        return [
            {
                name: "VixSrc [" + nameTags.join(" • ") + "]",
                title: epSuffix + titleParts.join(" | "),
                url: stream.url,
                quality: metrics.qualityLabel,
                language: langDetails.join(" • "),
                provider: "VixSrc",
                type: "hls",
                importanceScore: importance.score,
                headers: {
                    "Referer": host + "/",
                    "Origin": host,
                    "User-Agent": USER_AGENT
                }
            }
        ];
    } catch (err) {
        console.error("[VixSrc] Stream resolution failed:", err && err.message ? err.message : err);
        return [];
    }
}

if (typeof module !== "undefined" && module.exports) {
    module.exports = { getStreams: getStreams };
} else {
    globalThis.getStreams = getStreams;
}
