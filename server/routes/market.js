import { REGIONS, MARKET_REGIONS } from "../../shared/regions.js";

export function registerMarketRoutes(
	app,
	{ fetchJson, mapWithConcurrency, previousRegionalSellPrices },
) {

	const REGIONAL_PRICE_CACHE_TTL = 60 * 60 * 1000;
	const REGIONAL_PRICE_RETRY_DELAY = 60 * 1000;
	const regionalPriceCache = new Map();
	const regionalPriceInFlight = new Map();
	const regionalPriceRetryAfter = new Map();


	function parseSteamPrice(value) {
		if (typeof value !== "string" || !value.trim()) return null;
		// Ignore punctuation in currency suffixes such as the final dot in "руб.".
		const match = value.replace(/\u00a0/g, " ").match(/[+-]?\d[\d\s.,]*\d|[+-]?\d/);
		if (!match) return null;
		let normalized = match[0].replace(/\s/g, "");
		const comma = normalized.lastIndexOf(",");
		const dot = normalized.lastIndexOf(".");
		if (comma >= 0 && dot >= 0) {
			if (comma > dot) normalized = normalized.replace(/\./g, "").replace(",", ".");
			else normalized = normalized.replace(/,/g, "");
		} else if (comma >= 0 || dot >= 0) {
			const separator = comma >= 0 ? "," : ".";
			const decimals = normalized.length - normalized.lastIndexOf(separator) - 1;
			if (decimals === 3) normalized = normalized.replace(/[.,]/g, "");
			else normalized = normalized.replace(separator, ".");
		}
		const parsed = Number(normalized);
		return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
	}

	function formatRegionalPrice(value, currencyCode) {
		if (value == null) return null;
		return new Intl.NumberFormat("en-US", {
			style: "currency",
			currency: currencyCode,
			minimumFractionDigits: 2,
			maximumFractionDigits: 2,
		}).format(value);
	}

	async function getRegionalPrice(regionMeta) {
		const cacheKey = `${regionMeta.country}:${regionMeta.steamCurrency}`;
		const now = Date.now();
		const cached = regionalPriceCache.get(cacheKey);
		if (cached && now - cached.cachedAt < REGIONAL_PRICE_CACHE_TTL) {
			return { ...cached.value, cached: true, stale: false };
		}
		const retryAt = regionalPriceRetryAfter.get(cacheKey) || 0;
		if (now < retryAt) {
			if (cached) return { ...cached.value, cached: true, stale: true };
			throw new Error(`Steam price is temporarily unavailable for ${regionMeta.country}.`);
		}
		if (regionalPriceInFlight.has(cacheKey)) {
			try {
				return await regionalPriceInFlight.get(cacheKey);
			} catch (error) {
				if (cached) return { ...cached.value, cached: true, stale: true };
				throw error;
			}
		}

		const request = (async () => {
			const url = new URL("https://steamcommunity.com/market/priceoverview/");
			url.searchParams.set("appid", "440");
			url.searchParams.set("country", regionMeta.country);
			url.searchParams.set("currency", String(regionMeta.steamCurrency));
			url.searchParams.set("market_hash_name", "Mann Co. Supply Crate Key");
			const data = await fetchJson(url, {
				headers: {
					"User-Agent": "Mozilla/5.0 SteamPulseWeb/1.0",
					Accept: "application/json, text/plain, */*",
					Referer: "https://steamcommunity.com/market/listings/440/Mann-Co.-Supply-Crate-Key/",
					Origin: "https://steamcommunity.com",
				},
			});
			if (data?.success !== true && Number(data?.success) !== 1) {
				throw new Error(`Steam priceoverview returned success=${String(data?.success ?? "missing")} for ${regionMeta.country}.`);
			}
			const grossPrice = parseSteamPrice(data.lowest_price);
			if (grossPrice == null) {
				throw new Error(`Steam did not return a valid lowest price for ${regionMeta.country}.`);
			}
			const medianPrice = parseSteamPrice(data.median_price);
			const volume = Number(String(data.volume ?? "").replace(/[^0-9]/g, ""));
			const netPrice = Number((grossPrice * 0.87).toFixed(2));
			const value = {
				country: regionMeta.country,
				currency: regionMeta.steamCurrency,
				currencyCode: regionMeta.currency,
				grossPrice,
				lowestPrice: formatRegionalPrice(grossPrice, regionMeta.currency),
				netPrice,
				netPriceFormatted: formatRegionalPrice(netPrice, regionMeta.currency),
				medianPrice,
				medianPriceFormatted: formatRegionalPrice(medianPrice, regionMeta.currency),
				volume: Number.isFinite(volume) && volume > 0 ? volume : null,
				feeRate: 0.13,
				fetchedAt: new Date().toISOString(),
			};
			regionalPriceCache.set(cacheKey, { value, cachedAt: Date.now() });
			regionalPriceRetryAfter.delete(cacheKey);
			return { ...value, cached: false, stale: false };
		})();
		regionalPriceInFlight.set(cacheKey, request);
		try {
			return await request;
		} catch (error) {
			regionalPriceRetryAfter.set(cacheKey, Date.now() + REGIONAL_PRICE_RETRY_DELAY);
			if (cached) return { ...cached.value, cached: true, stale: true, warning: error.message };
			throw error;
		} finally {
			if (regionalPriceInFlight.get(cacheKey) === request) regionalPriceInFlight.delete(cacheKey);
		}
	}

	app.get("/api/market-regions", async (_req, res) => {
		try {
			const results = await mapWithConcurrency(MARKET_REGIONS, 3, async (region) => {
				const data = await getRegionalPrice(region);
				const code = region.marketCode || region.code;
				const previous = previousRegionalSellPrices.get(code);
				const change = previous == null ? null : data.grossPrice - previous;
				previousRegionalSellPrices.set(code, data.grossPrice);
				return {
					code,
					label: region.marketLabel || region.label,
					country: region.country,
					currency: region.steamCurrency,
					currencyCode: region.currency,
					lowestSell: data.grossPrice,
					lowestSellFormatted: data.lowestPrice,
					net: data.netPrice,
					netFormatted: data.netPriceFormatted,
					medianPrice: data.medianPrice,
					medianPriceFormatted: data.medianPriceFormatted,
					volume: data.volume,
					change: change == null ? null : Number(change.toFixed(2)),
					changeFormatted: change == null ? null : formatRegionalPrice(Math.abs(change), region.currency),
					fetchedAt: data.fetchedAt,
					cached: data.cached,
					stale: data.stale,
				};
			});
			const regions = results.filter((item) => item.status === "fulfilled").map((item) => item.value);
			const failures = results.map((item, index) => item.status === "rejected"
				? { region: MARKET_REGIONS[index]?.marketCode || MARKET_REGIONS[index]?.code, reason: item.reason?.message || "Unknown Steam error" }
				: null).filter(Boolean);
			if (!regions.length) throw new Error("Steam returned no valid regional price data. " + failures.map((item) => item.region + ": " + item.reason).join("; "));
			res.set("Cache-Control", "no-store");
			res.json({
				item: "Mann Co. Supply Crate Key",
				source: "Steam Community Market priceoverview",
				fetchedAt: new Date().toISOString(),
				regions,
				failedRegions: failures,
			});
		} catch (error) {
			console.error("Steam regional market request failed:", error);
			res.status(502).json({
				error: "Could not load TF2 Key prices from Steam Community Market.",
				detail: error.message,
			});
		}
	});

	app.get("/api/key-price", async (req, res) => {
		const region = String(req.query.region || "US").toUpperCase();
		const regionMeta = REGIONS.find((item) => item.code === region);
		if (!regionMeta) return res.status(400).json({ error: "Unsupported Steam region." });
		try {
			const data = await getRegionalPrice(regionMeta);
			res.set("Cache-Control", "no-store");
			return res.json({
				region,
				currency: regionMeta.steamCurrency,
				currencyCode: regionMeta.currency,
				lowestPrice: data.lowestPrice,
				grossPrice: data.grossPrice,
				feeRate: 0.13,
				netPrice: data.netPrice,
				fetchedAt: data.fetchedAt,
				cached: data.cached,
				stale: data.stale,
				...(data.warning ? { warning: data.warning } : {}),
			});
		} catch (error) {
			console.error(`Steam key price request failed for ${region}:`, error);
			return res.status(502).json({ error: error.message || `Could not load Steam key price for ${region}.` });
		}
	});

	app.get("/api/shop-data", async (_req, res) => {
		try {
			const response = await fetch(
				"https://api.codemage.ir/Projects/SteamPulse/ShopData/",
				{
					headers: {
						Accept: "application/json",
						"User-Agent": "SteamPulseWeb/1.0",
					},
					signal: AbortSignal.timeout(10000),
				},
			);
			if (!response.ok)
				return res
					.status(502)
					.json({ error: `Shop data API returned ${response.status}.` });
			const data = await response.json();
			const keyPrice = Number(String(data?.Key ?? "").replace(/[\\s,٬]/g, ""));
			if (!data || !Number.isFinite(keyPrice) || keyPrice <= 0) {
				return res
					.status(502)
					.json({ error: "Shop data API returned an invalid Key price." });
			}

			let steamKeyPriceUsd = null;
			let steamKeyPriceUpdatedAt = null;
			const cachedUsdKey = regionalPriceCache.get("US:1");
			if (cachedUsdKey?.value?.grossPrice > 0) {
				steamKeyPriceUsd = cachedUsdKey.value.grossPrice;
				steamKeyPriceUpdatedAt = cachedUsdKey.value.fetchedAt;
			}

			res.set("Cache-Control", "no-store");
			res.json({
				...data,
				Key: keyPrice,
				steamKeyPriceUsd,
				steamKeyPriceUpdatedAt,
			});
		} catch (error) {
			console.error("Shop data request failed:", error);
			res
				.status(502)
				.json({
					error: "Could not fetch live shop data.",
					detail: error.message,
				});
		}
	});
}
