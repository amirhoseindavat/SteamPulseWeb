// Single source of truth for Steam regions used by selectors, key pricing and Market.
const REGION_DEFINITIONS = [
	{ code: "US", label: "United States", country: "US", currency: "USD", steamCurrency: 1, selectable: true, market: true, selectorOrder: 1 },
	{ code: "GB", label: "United Kingdom", country: "GB", currency: "GBP", steamCurrency: 2, selectable: true, market: true, selectorOrder: 2 },
	{ code: "DE", label: "Germany", country: "DE", currency: "EUR", steamCurrency: 3, selectable: true, market: true, selectorOrder: 3, marketCode: "EU", marketLabel: "Europe" },
	{ code: "AR", label: "Argentina", country: "AR", currency: "USD", steamCurrency: 1, selectable: true, market: true, selectorOrder: 5 },
	{ code: "TR", label: "Türkiye", country: "TR", currency: "USD", steamCurrency: 1, selectable: true, market: true, selectorOrder: 4 },
	{ code: "UA", label: "Ukraine", country: "UA", currency: "UAH", steamCurrency: 18, selectable: true, market: true, selectorOrder: 7 },
	{ code: "RU", label: "Russia", country: "RU", currency: "RUB", steamCurrency: 5, selectable: true, market: true, selectorOrder: 10 },
	{ code: "IN", label: "India", country: "IN", currency: "INR", steamCurrency: 24, selectable: true, market: true, selectorOrder: 8 },
	{ code: "BR", label: "Brazil", country: "BR", currency: "BRL", steamCurrency: 7, selectable: true, market: true, selectorOrder: 9 },
	{ code: "KZ", label: "Kazakhstan", country: "KZ", currency: "KZT", steamCurrency: 37, selectable: true, market: true, selectorOrder: 11 },
	{ code: "CN", label: "China", country: "CN", currency: "CNY", steamCurrency: 23, selectable: true, market: true, selectorOrder: 12 },
	{ code: "JP", label: "Japan", country: "JP", currency: "JPY", steamCurrency: 8, selectable: true, market: true, selectorOrder: 13 },
	{ code: "PL", label: "Poland", country: "PL", currency: "PLN", steamCurrency: 6, selectable: true, market: true, selectorOrder: 6 },
];

export const ALL_REGIONS = Object.freeze(REGION_DEFINITIONS.map((region) => Object.freeze(region)));
export const REGIONS = ALL_REGIONS.filter((region) => region.selectable).sort((a, b) => a.selectorOrder - b.selectorOrder);
export const MARKET_REGIONS = ALL_REGIONS.filter((region) => region.market);

export function getRegionByCode(code) {
	return REGIONS.find((region) => region.code === String(code || "").toUpperCase()) || REGIONS[0];
}
