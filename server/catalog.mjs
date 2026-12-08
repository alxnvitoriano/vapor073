// Regras de preço do servidor. O navegador nunca decide quanto um pedido custa:
// o total é recalculado aqui a partir dos preços gravados no banco.
// Preços, sabores e estoque ficam nas tabelas products/flavors e são
// editados no painel admin (/admin). SEED só preenche um banco vazio.
export const KIT_PRICE = 19;
export const BULK_MIN = 3;        // 3+ unidades: 10% OFF
export const BULK_OFF = 0.10;
export const MAX_QTY = 10;
export const RECEIVE = ['Retirada', 'Entrega'];
export const STATUS = ['aguardando', 'confirmado', 'entregue', 'cancelado'];
// mudanças de status permitidas no painel
export const NEXT_STATUS = {
  aguardando: ['confirmado', 'cancelado'],
  confirmado: ['entregue', 'cancelado'],
  entregue: [],
  cancelado: [],
};

// catálogo inicial (o mesmo que estava fixo no site). Estoque começa sem controle (NULL).
export const SEED = [
  { id: 'lumma20', name: 'Lady Lumma', em: '20K', price: 119, flavors: [['Mint Ice', '#5ef0b0'], ['Lemon Lime', '#e6f25a'], ['Watermelon Ice', '#ff5d7a'], ['Green Apple', '#8fe06a']] },
  { id: 'lumma40', name: 'Lady Lumma', em: '40K', price: 159, flavors: [['Grape Ice', '#a463ff'], ['Blue Razz Ice', '#4fa8ff'], ['Strawberry Kiwi', '#ff5d8f'], ['Grape Berry', '#c24dff']] },
  { id: 'te30', name: 'Elfbar', em: 'TE30K', price: 139, flavors: [['Watermelon Ice', '#ff5d7a'], ['Strawberry Banana', '#ffb35d'], ['Cool Mint', '#5ef0d0'], ['Blue Razz Ice', '#4fa8ff']] },
  { id: 'ice40', name: 'Icekng', em: '40K', price: 149, flavors: [['Ice Mint', '#5ef0d0'], ['Grape Ice', '#a463ff'], ['Spearmint', '#7ee08a'], ['Blueberry Ice', '#5d7cff']] },
  { id: 'v155', name: 'Ignite', em: 'V155', price: 129, flavors: [['Strawberry Ice', '#ff5d8f'], ['Watermelon Gum', '#ff7aa8'], ['Pink Lemonade', '#ffd35d'], ['Menthol', '#5ef0d0']] },
];

export const round2 = n => Math.round(n * 100) / 100;

export function lineTotal(price, qty, kit) {
  let t = price * qty;
  if (qty >= BULK_MIN) t *= 1 - BULK_OFF;
  if (kit) t += KIT_PRICE;
  return round2(t);
}
