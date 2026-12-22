/** Kuruş as printed text: `1.250,50 TL`, whole liras without their kuruş. */
const money = (amount: number): string =>
  `${(amount / 100).toLocaleString("tr-TR", {
    minimumFractionDigits: amount % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })} TL`;

export { money };
