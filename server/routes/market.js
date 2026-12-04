export function registerMarketRoutes(
	app,
	{ fetchJson, mapWithConcurrency, previousRegionalSellPrices },
) {
	const TF2_MARKET_REGIONS = [
		{
			code: "US",
			label: "United States",
			flag: "🇺🇸",
			country: "US",
			currency: 1,
			currencyCode: "USD",
		},
		{
			code: "GB",
			label: "United Kingdom",
			flag: "🇬🇧",
			country: "GB",
			currency: 2,
			currencyCode: "GBP",
		},
		{
			code: "EU",
			label: "Europe",
			flag: "🇪🇺",
			country: "DE",
			currency: 3,
			currencyCode: "EUR",
		},
		{
			code: "AR",
			label: "Argentina",
			flag: "🇦🇷",
			country: "AR",
			currency: 1,
			currencyCode: "USD",
		},
		{
			code: "TR",
			label: "Türkiye",
			flag: "🇹🇷",
			country: "TR",
			currency: 1,
			currencyCode: "USD",
		},
		{
			code: "UA",
			label: "Ukraine",
			flag: "🇺🇦",
			country: "UA",
			currency: 18,
			currencyCode: "UAH",
		},
		{
			code: "RU",
			label: "Russia",
			flag: "🇷🇺",
			country: "RU",
			currency: 5,
			currencyCode: "RUB",
		},
		{
			code: "IN",
			label: "India",
			flag: "🇮🇳",
			country: "IN",
			currency: 24,
			currencyCode: "INR",
		},
		{
			code: "BR",
			label: "Brazil",
			flag: "🇧🇷",
			country: "BR",
			currency: 7,
			currencyCode: "BRL",
		},
		{
			code: "KZ",
			label: "Kazakhstan",
			flag: "🇰🇿",
			country: "KZ",
			currency: 37,
			currencyCode: "KZT",
		},
		{
			code: "CN",
			label: "China",
			flag: "🇨🇳",
			country: "CN",
			currency: 23,
			currencyCode: "CNY",
		},
		{
			code: "JP",
			label: "Japan",
			flag: "🇯🇵",
			country: "JP",
			currency: 8,
			currencyCode: "JPY",
		},
	];

	const fetchOrderbook = async (currency) => {
		const url = new URL("https://steamcommunity.com/market/orderbook");
		url.searchParams.set("q", "Load");
		url.searchParams.set(
			"qp",
			JSON.stringify([440, "Mann Co. Supply Crate Key"]),
		);

		const response = await fetchJson(url, {
			headers: {
				"User-Agent":
					"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
				Accept: "application/json, text/plain, */*",
				Referer:
					"https://steamcommunity.com/market/listings/440/Mann-Co.-Supply-Crate-Key/",
				Origin: "https://steamcommunity.com",
				Cookie: `steamCurrencyId=${currency}`,
			},
		});

		const payload = response?.data;
		if (payload?.success !== true || !payload?.data) {
			throw new Error("Steam returned an invalid orderbook response.");
		}

		const orderbook = payload.data;
		const actualCurrency = Number(orderbook.eCurrency);
		if (!Number.isInteger(actualCurrency) || actualCurrency !== Number(currency)) {
			throw new Error(
				`Steam returned currency ${actualCurrency || "unknown"} instead of requested currency ${currency}.`,
			);
		}
		return orderbook;
	};

	const formatCurrency = (amount, currencyCode) =>
		amount == null
			? null
			: new Intl.NumberFormat("en-US", {
					style: "currency",
					currency: currencyCode,
					minimumFractionDigits: 2,
					maximumFractionDigits: 2,
				}).format(amount);

	app.get("/api/market-regions", async (_req, res) => {
		try {
			const results = await mapWithConcurrency(
				TF2_MARKET_REGIONS,
				2,
				async (region) => {
					const data = await fetchOrderbook(region.currency);
					const lowest = Number(data.amtMinSellOrder);
					const highestBuy = Number(data.amtMaxBuyOrder);
					const price =
						Number.isFinite(lowest) && lowest > 0 ? lowest / 100 : null;
					const buyPrice =
						Number.isFinite(highestBuy) && highestBuy > 0
							? highestBuy / 100
							: null;
					const net = price == null ? null : price * 0.87;
					const previous = previousRegionalSellPrices.get(region.code);
					const change =
						price == null || previous == null ? null : price - previous;
					if (price != null) previousRegionalSellPrices.set(region.code, price);

					return {
						...region,
						lowestSell: price,
						lowestSellFormatted: formatCurrency(price, region.currencyCode),
						net: net == null ? null : Number(net.toFixed(2)),
						netFormatted: formatCurrency(
							net == null ? null : Number(net.toFixed(2)),
							region.currencyCode,
						),
						change: change == null ? null : Number(change.toFixed(2)),
						changeFormatted:
							change == null
								? null
								: formatCurrency(Math.abs(change), region.currencyCode),
						highestBuy: buyPrice,
						sellOrderCount: data.cSellOrders ?? null,
						buyOrderCount: data.cBuyOrders ?? null,
					};
				},
			);

			const regions = results
				.filter((item) => item.status === "fulfilled")
				.map((item) => item.value);
			const failures = results
				.map((item, index) =>
					item.status === "rejected"
						? {
								region: TF2_MARKET_REGIONS[index]?.code,
								reason: item.reason?.message || "Unknown Steam error",
							}
						: null,
				)
				.filter(Boolean);

			if (!regions.length) {
				console.error("Steam histogram failed for all regions:", failures);
				throw new Error(
					"Steam returned no valid histogram data. " +
						failures.map((item) => `${item.region}: ${item.reason}`).join("; "),
				);
			}

			res.set("Cache-Control", "no-store");
			res.json({
				item: "Mann Co. Supply Crate Key",
				source: "Steam Community Market orderbook",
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

	const TF2_KEY_PRICE_CURRENCY_CODES = {
		US: "USD",
		GB: "GBP",
		DE: "EUR",
		TR: "USD",
		AR: "USD",
		PL: "PLN",
		UA: "UAH",
		IN: "INR",
		BR: "BRL",
	};
	const TF2_KEY_PRICE_CURRENCIES = {
		US: 1, // USD
		GB: 2, // GBP
		DE: 3, // EUR
		TR: 1, // USD (Steam pricing used by this calculator)
		AR: 1, // USD (Steam pricing used by this calculator)
		PL: 6, // PLN
		UA: 18, // UAH
		IN: 24, // INR
		BR: 7, // BRL
	};

	// Keep the last valid regional price even after its fresh-cache window expires.
	// This lets the calculator continue working while Steam is rate-limiting requests.
	const REGIONAL_KEY_PRICE_CACHE_TTL = 60 * 60 * 1000;
	const REGIONAL_KEY_PRICE_RETRY_DELAY = 60 * 1000;
	const regionalKeyPriceCache = new Map();
	const regionalKeyPriceInFlight = new Map();
	const regionalKeyPriceRetryAfter = new Map();

	app.get("/api/key-price", async (req, res) => {
		const region = String(req.query.region || "US").toUpperCase();
		const currency = TF2_KEY_PRICE_CURRENCIES[region];
		if (!currency)
			return res.status(400).json({ error: "Unsupported Steam region." });

		const now = Date.now();
		const cachedPrice = regionalKeyPriceCache.get(region);

		// Serve a fresh cached value without contacting Steam.
		if (
			cachedPrice &&
			now - cachedPrice.cachedAt < REGIONAL_KEY_PRICE_CACHE_TTL
		) {
			return res.json({ ...cachedPrice.value, cached: true, stale: false });
		}

		// If Steam recently failed, avoid hammering it. Use stale data if available.
		const retryAt = regionalKeyPriceRetryAfter.get(region) || 0;
		if (now < retryAt) {
			if (cachedPrice) {
				return res.json({
					...cachedPrice.value,
					cached: true,
					stale: true,
					warning:
						"Steam is temporarily limiting requests; showing the last valid cached price.",
				});
			}
			return res.status(502).json({
				error: `Steam price is temporarily unavailable for ${region}.`,
				retryAfter: new Date(retryAt).toISOString(),
			});
		}

		// Reuse an in-progress request for the same region.
		if (regionalKeyPriceInFlight.has(region)) {
			try {
				const value = await regionalKeyPriceInFlight.get(region);
				return res.json(value);
			} catch (error) {
				if (cachedPrice) {
					return res.json({
						...cachedPrice.value,
						cached: true,
						stale: true,
						warning:
							"Steam is temporarily unavailable; showing the last valid cached price.",
					});
				}
				return res
					.status(502)
					.json({
						error:
							error.message || `Could not load Steam key price for ${region}.`,
					});
			}
		}

		const request = (async () => {
			const regionMeta = TF2_MARKET_REGIONS.find(
				(item) => item.code === region || item.country === region,
			) || { currency, currencyCode: TF2_KEY_PRICE_CURRENCY_CODES[region] };
			const data = await fetchOrderbook(currency);
			const rawSellOrder = Number(data?.amtMinSellOrder);
			const grossPrice =
				Number.isFinite(rawSellOrder) && rawSellOrder > 0
					? rawSellOrder / 100
					: NaN;
			if (!Number.isFinite(grossPrice) || grossPrice <= 0)
				throw new Error(
					`Steam did not return a valid orderbook key price for ${region}.`,
				);

			const netPrice = Number((grossPrice * 0.87).toFixed(2));
			const value = {
				region,
				currency,
				lowestPrice: formatCurrency(grossPrice, regionMeta.currencyCode || TF2_KEY_PRICE_CURRENCY_CODES[region]),
				grossPrice,
				feeRate: 0.13,
				netPrice,
				fetchedAt: new Date().toISOString(),
				cached: false,
				stale: false,
			};
			regionalKeyPriceCache.set(region, { value, cachedAt: Date.now() });
			regionalKeyPriceRetryAfter.delete(region);
			return value;
		})();

		regionalKeyPriceInFlight.set(region, request);
		try {
			const value = await request;
			res.set("Cache-Control", "no-store");
			return res.json(value);
		} catch (error) {
			console.error(`Steam key price request failed for ${region}:`, error);
			regionalKeyPriceRetryAfter.set(
				region,
				Date.now() + REGIONAL_KEY_PRICE_RETRY_DELAY,
			);

			if (cachedPrice) {
				res.set("Cache-Control", "no-store");
				return res.json({
					...cachedPrice.value,
					cached: true,
					stale: true,
					warning:
						error.message ||
						"Steam is temporarily unavailable; showing the last valid cached price.",
				});
			}

			return res.status(502).json({
				error: error.message || `Could not load Steam key price for ${region}.`,
				retryAfter: new Date(
					Date.now() + REGIONAL_KEY_PRICE_RETRY_DELAY,
				).toISOString(),
			});
		} finally {
			regionalKeyPriceInFlight.delete(region);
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
			const cachedUsdKey = regionalKeyPriceCache.get("US");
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
