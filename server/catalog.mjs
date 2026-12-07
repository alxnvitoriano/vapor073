// Server-side price table. The browser never decides what an order costs:
// totals are recomputed here from these values.
// Keep in sync with PRODUCTS / KIT_PRICE in index.html.
export const KIT_PRICE = 19;
export const BULK_MIN = 3;        // 3+ unidades: 10% OFF
export const BULK_OFF = 0.10;
export const MAX_QTY = 10;
export const RECEIVE = ['Retirada', 'Entrega', 'Combinar no Direct'];

export const CATALOG = {
  lumma20: { name: 'Lady Lumma', em: '20K', price: 119, flavors: ['Mint Ice', 'Lemon Lime', 'Watermelon Ice', 'Green Apple'] },
  lumma40: { name: 'Lady Lumma', em: '40K', price: 159, flavors: ['Grape Ice', 'Blue Razz Ice', 'Strawberry Kiwi', 'Grape Berry'] },
  te30:    { name: 'Elfbar',     em: 'TE30K', price: 139, flavors: ['Watermelon Ice', 'Strawberry Banana', 'Cool Mint', 'Blue Razz Ice'] },
  ice40:   { name: 'Icekng',     em: '40K', price: 149, flavors: ['Ice Mint', 'Grape Ice', 'Spearmint', 'Blueberry Ice'] },
  v155:    { name: 'Ignite',     em: 'V155', price: 129, flavors: ['Strawberry Ice', 'Watermelon Gum', 'Pink Lemonade', 'Menthol'] },
};

export const round2 = n => Math.round(n * 100) / 100;

export function lineTotal(price, qty, kit) {
  let t = price * qty;
  if (qty >= BULK_MIN) t *= 1 - BULK_OFF;
  if (kit) t += KIT_PRICE;
  return round2(t);
}
