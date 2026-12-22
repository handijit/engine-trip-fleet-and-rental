/** Kuruş as printed text: `1.250,50 TL`, whole liras without their kuruş. */
const money = (amount: number): string =>
  `${(amount / 100).toLocaleString("tr-TR", {
    minimumFractionDigits: amount % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })} TL`;

/** A unit price in ten-thousandths of a lira as printed text: `2,50 TL`. */
const unitPriceText = (price: number): string =>
  `${(price / 10_000).toLocaleString("tr-TR", {
    minimumFractionDigits: price % 10_000 === 0 ? 0 : 2,
    maximumFractionDigits: 4,
  })} TL`;

export { money, unitPriceText };
