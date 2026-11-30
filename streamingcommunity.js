/*
 * NuvioTV local plugin for StreamingCommunity (Stream4Me logic).
 * Target runtime: NuvioTV QuickJS environment (fetch, cheerio, URL, TMDB_API_KEY).
 */

var CHANNELS_JSON_URL = "https://raw.githubusercontent.com/Stream4me/addon/master/channels.json";
var DEFAULT_SC_HOST = "https://streamingcommunityz.mov";
var DEFAULT_SCWS_HOST = "https://vixcloud.cc";
var USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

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

    return {
        url: finalUrl,
        canPlayFHD: canPlayFHD,
        embedOrigin: parsedEmbed.origin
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
        var langLabel = isSubIta ? "Sub-ITA" : "ITA";
        var qualityLabel = stream.canPlayFHD ? "1080p" : "720p";
        var displayName = (match.detail && match.detail.name) || match.item.name || meta.title;
        var epSuffix = type === "tv" ? (" S" + String(season).padStart(2, "0") + "E" + String(episode).padStart(2, "0")) : "";

        return [
            {
                name: "StreamingCommunity [" + langLabel + "]",
                title: displayName + epSuffix + " (" + qualityLabel + ")",
                url: stream.url,
                quality: qualityLabel,
                language: langLabel,
                provider: "StreamingCommunity",
                type: "hls",
                headers: {
                    "Referer": stream.embedOrigin + "/",
                    "User-Agent": USER_AGENT
                }
            }
        ];
    } catch (err) {
        console.error("[StreamingCommunity] Stream resolution failed:", err && err.message ? err.message : err);
        return [];
    }
}

if (typeof module !== "undefined" && module.exports) {
    module.exports = { getStreams: getStreams };
} else {
    globalThis.getStreams = getStreams;
}
