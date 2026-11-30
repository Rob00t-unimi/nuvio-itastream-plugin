/*
 * NuvioTV local plugin for AnimeUnity (Stream4Me logic).
 * Target runtime: NuvioTV QuickJS environment (fetch, cheerio, URL, URLSearchParams, TMDB_API_KEY).
 */

var CHANNELS_JSON_URL = "https://raw.githubusercontent.com/Stream4me/addon/master/channels.json";
var DEFAULT_AU_HOST = "https://animeunity.cx";
var DEFAULT_SCWS_HOST = "https://vixcloud.cc";
var USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

var ISO_LANG_MAP = {
    "ita": "ITA",
    "it": "ITA",
    "eng": "ENG",
    "en": "ENG",
    "jpn": "JPN",
    "ja": "JPN",
    "spa": "SPA",
    "es": "SPA",
    "fre": "FRE",
    "fra": "FRE",
    "fr": "FRE"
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
    var jaccard = union > 0 ? common / union : 0;
    return jaccard;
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
        "Accept": "application/json",
        "X-Requested-With": "XMLHttpRequest"
    };
    if (extraHeaders) {
        var keys = Object.keys(extraHeaders);
        for (var i = 0; i < keys.length; i++) headers[keys[i]] = extraHeaders[keys[i]];
    }
    var res = await fetch(url, { method: "GET", headers: headers });
    if (!res || !res.ok) throw new Error("HTTP " + (res ? res.status : 0) + " for " + url);
    return await res.json();
}

async function getAnimeUnityHost() {
    try {
        var channels = await fetchJson(CHANNELS_JSON_URL);
        var host = channels && channels.direct && channels.direct.animeunity;
        if (host && typeof host === "string") return host.replace(/\/+$/, "");
    } catch (e) {}
    return DEFAULT_AU_HOST;
}

async function getTmdbMeta(tmdbId, mediaType) {
    var apiKey = (typeof TMDB_API_KEY !== "undefined" && TMDB_API_KEY)
        ? TMDB_API_KEY
        : (globalThis.SCRAPER_SETTINGS && globalThis.SCRAPER_SETTINGS.tmdbApiKey) || "";

    if (!apiKey) return null;

    var endpoint = mediaType === "tv" ? "tv" : "movie";
    var url = "https://api.themoviedb.org/3/" + endpoint + "/" + encodeURIComponent(String(tmdbId)) +
        "?api_key=" + encodeURIComponent(apiKey) + "&language=it-IT";
    var data = await fetchJson(url);
    if (!data) return null;

    var enTitle = "";
    try {
        var enUrl = "https://api.themoviedb.org/3/" + endpoint + "/" + encodeURIComponent(String(tmdbId)) +
            "?api_key=" + encodeURIComponent(apiKey) + "&language=en-US";
        var enData = await fetchJson(enUrl);
        enTitle = (enData && (enData.title || enData.name)) || "";
    } catch (e) {}

    var genres = Array.isArray(data.genres) ? data.genres : [];
    var isAnimation = false;
    for (var i = 0; i < genres.length; i++) {
        if (Number(genres[i].id) === 16) {
            isAnimation = true;
            break;
        }
    }

    var rawDate = data.release_date || data.first_air_date || "";
    var year = rawDate ? parseInt(rawDate.slice(0, 4), 10) : null;
    if (isNaN(year)) year = null;

    return {
        tmdbId: Number(tmdbId),
        title: data.title || data.name || "",
        enTitle: enTitle,
        originalTitle: data.original_title || data.original_name || "",
        year: year,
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

function computeStreamImportance(metrics, options) {
    var opts = options || {};
    var preferredLang = normalizeLangCode(opts.preferredLang || "ITA");
    var isDubIta = !!opts.isDubIta;
    var providerWeight = typeof opts.providerWeight === "number" ? opts.providerWeight : 24;

    var hasPreferredAudio = metrics.audioLanguages.length > 0
        ? metrics.audioLanguages.indexOf(preferredLang) !== -1
        : isDubIta;
    var hasPreferredSub = metrics.subtitleLanguages.indexOf(preferredLang) !== -1 || !isDubIta;

    var languageScore = hasPreferredAudio ? 400 : (hasPreferredSub ? 180 : 0);
    var h = metrics.maxHeight || 0;
    var resolutionScore = h >= 2160 ? 300 : h >= 1080 ? 240 : h >= 720 ? 160 : h >= 480 ? 80 : 30;
    var mbps = metrics.maxBandwidthBps > 0 ? (metrics.maxBandwidthBps / 1000000) : 0;
    var bitrateScore = Math.min(100, Math.round(mbps * 15));
    var multiAudioScore = metrics.isMultiAudio ? 40 + Math.min(30, Math.max(0, metrics.audioLanguages.length - 1) * 15) : 0;
    var subtitleScore = (hasPreferredSub ? 30 : 0) +
        (metrics.isMultiSub ? 20 + Math.min(20, Math.max(0, metrics.subtitleLanguages.length - 1) * 4) : 0);
    var streamTechScore = (metrics.renditionCount > 1 ? 30 : 15) + Math.min(30, Math.max(0, providerWeight));

    return {
        score: languageScore + resolutionScore + bitrateScore + multiAudioScore + subtitleScore + streamTechScore,
        hasPreferredAudio: hasPreferredAudio,
        hasPreferredSub: hasPreferredSub
    };
}

async function searchAnimeArchive(host, queryText) {
    var url = host + "/api/archive?query=" + encodeURIComponent(queryText);
    var json = await fetchJson(url, { "Referer": host + "/" });
    var records = (json && json.data) || [];
    if (records && !Array.isArray(records) && Array.isArray(records.data)) {
        records = records.data;
    }
    return Array.isArray(records) ? records : [];
}

function scoreAnimeRecord(rec, meta, mediaType) {
    var score = 0;
    var candidates = [rec.title_eng || "", rec.title || "", rec.title_it || "", rec.title_ja || ""];
    var queries = [meta.title || "", meta.enTitle || "", meta.originalTitle || ""];
    var sim = 0;
    for (var q = 0; q < queries.length; q++) {
        if (!queries[q]) continue;
        for (var c = 0; c < candidates.length; c++) {
            if (!candidates[c]) continue;
            var s = titleSimilarity(queries[q], candidates[c]);
            if (s > sim) sim = s;
        }
    }
    score += sim * 60;

    var recType = String(rec.type || "").toLowerCase();
    if (mediaType === "movie") {
        score += recType === "movie" ? 20 : -20;
    } else {
        if (recType === "tv") score += 20;
        else if (recType === "movie") score -= 25;
        else score -= 10;
    }

    var recYear = rec.year ? parseInt(String(rec.year), 10) : (rec.date ? parseInt(String(rec.date).slice(0, 4), 10) : null);
    if (meta.year && recYear && !isNaN(recYear)) {
        var diff = Math.abs(meta.year - recYear);
        if (diff === 0) score += 20;
        else if (diff === 1) score += 10;
        else score -= Math.min(diff * 4, 20);
    }

    if (Number(rec.dub || 0) === 1 || /\(ita\)/i.test((rec.title || "") + " " + (rec.title_eng || ""))) {
        score += 5;
    }
    return score;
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

async function resolveAnimeEpisodeStream(host, rec, mediaType, season, episode) {
    var animeBase = host + "/anime/" + rec.id + "-" + rec.slug;
    var html = await fetchText(animeBase, { "Referer": host + "/" });
    var page = extractDataPage(html);
    var props = (page && page.props) || {};
    var loaded = props.loadedEpisodes || {};
    var episodes = Array.isArray(loaded.episodes) ? loaded.episodes.slice() : [];

    var targetEpNum = mediaType === "movie" ? 1 : Number(episode || 1);
    var matchedEp = null;

    for (var i = 0; i < episodes.length; i++) {
        if (Number(episodes[i].number) === targetEpNum) {
            matchedEp = episodes[i];
            break;
        }
    }

    if (!matchedEp && loaded.total && episodes.length < loaded.total) {
        var tabSize = loaded.tab_size || 120;
        var startOffset = Math.max(1, targetEpNum - 5);
        var endOffset = startOffset + tabSize - 1;
        try {
            var epJson = await fetchJson(host + "/api/anime/" + rec.id + "/episodes?start=" + startOffset + "&end=" + endOffset, { "Referer": animeBase });
            var moreEps = (epJson && epJson.episodes) || [];
            for (var j = 0; j < moreEps.length; j++) {
                if (Number(moreEps[j].number) === targetEpNum) {
                    matchedEp = moreEps[j];
                    break;
                }
            }
        } catch (e) {}
    }

    if (!matchedEp) return null;

    var epPageUrl = animeBase + "/" + matchedEp.id;
    var epHtml = await fetchText(epPageUrl, { "Referer": animeBase });
    var epPage = extractDataPage(epHtml);
    var epProps = (epPage && epPage.props) || {};
    var scwsUrl = (epProps.scws_url || DEFAULT_SCWS_HOST).replace(/\/+$/, "");

    var embedUrl = null;
    if (epProps.embedUrl) {
        embedUrl = epProps.embedUrl.indexOf("//") === 0 ? "https:" + epProps.embedUrl :
            (epProps.embedUrl.indexOf("/") === 0 ? scwsUrl + epProps.embedUrl : epProps.embedUrl);
    } else if (matchedEp.scws_id) {
        embedUrl = scwsUrl + "/embed/" + matchedEp.scws_id + "?canPlayFHD=1&skin=animeunity2";
    } else if (epProps.video && epProps.video.scws_id) {
        embedUrl = scwsUrl + "/embed/" + epProps.video.scws_id + "?canPlayFHD=1&skin=animeunity2";
    }

    if (!embedUrl) return null;

    var embedHtml = await fetchText(embedUrl, { "Referer": epPageUrl });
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
    for (var k = 0; k < pKeys.length; k++) merged[pKeys[k]] = params[pKeys[k]];

    var qs = new URLSearchParams(merged).toString();
    var finalUrl = parsedPlaylist.origin + parsedPlaylist.pathname + (qs ? "?" + qs : "");

    var m3u8Text = "";
    try {
        m3u8Text = await fetchText(finalUrl, { "Referer": parsedEmbed.origin + "/" });
    } catch (e) {}

    var metrics = parseM3u8Metadata(m3u8Text, canPlayFHD);
    var isDubIta = Number(rec.dub || 0) === 1 || /\(ita\)/i.test((rec.title || "") + " " + (rec.title_eng || ""));

    return {
        url: finalUrl,
        embedOrigin: parsedEmbed.origin,
        metrics: metrics,
        isDubIta: isDubIta,
        displayName: decodeHtmlEntities(rec.title_eng || rec.title || "")
    };
}

async function getStreams(tmdbId, mediaType, season, episode) {
    if (!tmdbId) return [];

    var type = normalizeMediaType(mediaType);
    if (type === "tv" && (!season || !episode)) return [];

    try {
        var meta = await getTmdbMeta(tmdbId, type);
        if (!meta || !meta.title || !meta.isAnimation) {
            return [];
        }

        var host = await getAnimeUnityHost();
        var records = await searchAnimeArchive(host, meta.title);
        if ((!records || records.length === 0) && meta.enTitle && meta.enTitle !== meta.title) {
            records = await searchAnimeArchive(host, meta.enTitle);
        }
        if ((!records || records.length === 0) && meta.originalTitle && meta.originalTitle !== meta.title) {
            records = await searchAnimeArchive(host, meta.originalTitle);
        }
        if (!records || records.length === 0) return [];

        var scored = records.map(function(rec) {
            return { rec: rec, score: scoreAnimeRecord(rec, meta, type) };
        }).filter(function(item) {
            return item.score >= 65;
        }).sort(function(a, b) {
            return b.score - a.score;
        });

        if (scored.length === 0) return [];
        var topRec = scored[0].rec;
        var topNormTitle = normalizeText(topRec.title_eng || topRec.title || topRec.title_it || "");
        var sameTitleRecords = scored.filter(function(item) {
            var t = normalizeText(item.rec.title_eng || item.rec.title || item.rec.title_it || "");
            return t === topNormTitle;
        });

        var results = [];
        var limit = Math.min(sameTitleRecords.length, 2);
        for (var i = 0; i < limit; i++) {
            try {
                var resolved = await resolveAnimeEpisodeStream(host, sameTitleRecords[i].rec, type, season, episode);
                if (!resolved) continue;

                var metrics = resolved.metrics;
                var importance = computeStreamImportance(metrics, {
                    preferredLang: "ITA",
                    isDubIta: resolved.isDubIta,
                    providerWeight: 24
                });

                var primaryLang = resolved.isDubIta ? "ITA" : "Sub-ITA";
                var nameTags = [primaryLang];
                if (metrics.isMultiAudio) nameTags.push("Multi-Audio");
                if (metrics.isMultiSub) nameTags.push("Multi-Sub");

                var langDetails = [primaryLang];
                if (metrics.isMultiAudio && metrics.audioLanguages.length > 0) {
                    langDetails.push("Multi-Audio (" + metrics.audioLanguages.join("/") + ")");
                }
                if (metrics.isMultiSub) {
                    langDetails.push("Multi-Sub (" + metrics.subtitleTrackCount + ")");
                }
                if (metrics.mbps) langDetails.push(metrics.mbps + " Mbps");

                var epSuffix = type === "tv" ? (" S" + String(season).padStart(2, "0") + "E" + String(episode).padStart(2, "0")) : "";
                var titleParts = [metrics.qualityLabel];
                if (metrics.mbps) titleParts.push(metrics.mbps + " Mbps");
                titleParts.push("Score: " + importance.score);

                results.push({
                    name: "AnimeUnity [" + nameTags.join(" • ") + "]",
                    title: resolved.displayName + epSuffix + " (" + titleParts.join(" | ") + ")",
                    url: resolved.url,
                    quality: metrics.qualityLabel,
                    language: langDetails.join(" • "),
                    provider: "AnimeUnity",
                    type: "hls",
                    importanceScore: importance.score,
                    headers: {
                        "Referer": resolved.embedOrigin + "/",
                        "User-Agent": USER_AGENT
                    }
                });
            } catch (e) {}
        }

        results.sort(function(a, b) {
            return (b.importanceScore || 0) - (a.importanceScore || 0);
        });
        return results;
    } catch (err) {
        console.error("[AnimeUnity] Stream resolution failed:", err && err.message ? err.message : err);
        return [];
    }
}

if (typeof module !== "undefined" && module.exports) {
    module.exports = { getStreams: getStreams };
} else {
    globalThis.getStreams = getStreams;
}
