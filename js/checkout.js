/**
 * ============================================================================
 * js/checkout.js — Módulo Independiente de Cierre de Venta (IVONDI)
 * ============================================================================
 * Encapsula:
 *  1. Catálogo oficial de departamentos del Perú (24 departamentos + Callao).
 *  2. Modalidad de envío exclusiva por Agencia Shalom (pago en destino al recoger).
 *  3. Generación y despacho del pedido por WhatsApp (+51 989 634 384).
 *
 * PUNTO DE INTEGRACIÓN FUTURA PARA PASARELAS DE PAGO:
 * Para migrar a Culqi, Mercado Pago o Shopify Storefront API, basta con
 * reemplazar la lógica dentro de `processCheckoutOrder(orderPayload, config)`.
 */

export const PERU_DEPARTMENTS = [
  'Lima',
  'Callao',
  'Amazonas',
  'Áncash',
  'Apurímac',
  'Arequipa',
  'Ayacucho',
  'Cajamarca',
  'Cusco',
  'Huancavelica',
  'Huánuco',
  'Ica',
  'Junín',
  'La Libertad',
  'Lambayeque',
  'Loreto',
  'Madre de Dios',
  'Moquegua',
  'Pasco',
  'Piura',
  'Puno',
  'San Martín',
  'Tacna',
  'Tumbes',
  'Ucayali'
];

export function formatCurrency(amount, symbol = 'S/') {
  const safeValue = Number.isFinite(Number(amount)) ? Number(amount) : 0;
  return `${symbol} ${safeValue.toFixed(2)}`;
}

export function calculateShipping() {
  return {
    cost: 0,
    isFree: false,
    payAtAgency: true,
    label: 'Agencia Shalom',
    displayText: 'Pago en destino (al recoger)'
  };
}

export function buildWhatsAppOrderMessage(orderPayload, config) {
  const symbol = config?.tienda?.simbolo_moneda || 'S/';
  const { items, customer, totals } = orderPayload;

  const lines = [
    '*NUEVO PEDIDO — IVONDI Moda Femenina*',
    '-----------------------------------',
    '*PRENDAS SELECCIONADAS:*'
  ];

  items.forEach((item, idx) => {
    const lineTotal = item.precio_efectivo * item.cantidad;
    lines.push(
      `  ${idx + 1}. *${item.nombre}* (x${item.cantidad})\n     Color: ${item.color} | Talla: ${item.talla}\n     Subtotal: ${formatCurrency(lineTotal, symbol)}`
    );
  });

  lines.push('');
  lines.push('-----------------------------------');
  lines.push('*DATOS DE ENVÍO Y PAGO:*');
  lines.push(`• Cliente: ${customer.nombre}`);
  lines.push(`• Celular/WhatsApp: ${customer.celular}`);
  lines.push(`• Destino: ${customer.distrito}, ${customer.departamento}`);
  lines.push('• Modalidad de entrega: Agencia Shalom');
  lines.push(`• Sede Shalom / Referencia: ${customer.direccion}`);
  lines.push(`• Método de pago: ${customer.metodo_pago}`);

  lines.push('');
  lines.push('-----------------------------------');
  lines.push(`Subtotal prendas: ${formatCurrency(totals.subtotal, symbol)}`);
  if (totals.savings > 0) {
    lines.push(`Ahorro en ofertas: -${formatCurrency(totals.savings, symbol)}`);
  }
  lines.push('Envío (Agencia Shalom): Pago en destino al recoger en agencia');
  lines.push(`*TOTAL A PAGAR: ${formatCurrency(totals.grandTotal, symbol)}*`);

  return lines.join('\n');
}

export function processCheckoutOrder(orderPayload, config) {
  const rawPhone = String(config?.tienda?.whatsapp || '51989634384').replace(/\D/g, '');
  const messageText = buildWhatsAppOrderMessage(orderPayload, config);
  const whatsappUrl = `https://wa.me/${rawPhone}?text=${encodeURIComponent(messageText)}`;

  const win = window.open(whatsappUrl, '_blank', 'noopener,noreferrer');
  if (!win) {
    window.location.href = whatsappUrl;
  }

  return {
    channel: 'whatsapp',
    whatsappUrl,
    messageText
  };
}
