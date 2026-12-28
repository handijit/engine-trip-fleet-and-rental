import { formatMoney, formatPrice } from "@handijitcom/app-kit";
import type { Kurus, Price4 } from "@handijitcom/decimal";

/** Kuruş as every screen and paper writes them: `1.250,50 TL`, `7.104,00 TL`. */
const money = (amount: number): string => formatMoney(amount as Kurus);

/** A unit price in ten-thousandths of a lira, with two to four decimals: `2,50 TL`, `1,2345 TL`. */
const unitPriceText = (price: number): string =>
  formatPrice(price as Price4, "TRY");

export { money, unitPriceText };
