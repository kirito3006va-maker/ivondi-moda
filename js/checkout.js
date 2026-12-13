/**
 * ============================================================================
 * js/checkout.js — Módulo Independiente de Cierre de Venta (IVONDI)
 * ============================================================================
 * Encapsula:
 *  1. Catálogo oficial de departamentos del Perú (24 departamentos + Callao).
 *  2. Cálculo de tarifas de envío (delivery local vs. agencias Shalom / Olva).
 *  3. Generación y despacho del pedido por WhatsApp.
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

export function isLimaOrCallao(department) {
  return department === 'Lima' || department === 'Callao';
}

export function calculateShipping({ subtotal, department, deliveryType, shippingConfig }) {
  const envios = shippingConfig || {};
  const tarifas = envios.tarifas || {};
  const tiempos = envios.tiempos || {};
  const freeMin = Number(envios.monto_envio_gratis ?? 180);
  const local = isLimaOrCallao(department);

  let rateKey = 'delivery_lima';
  let baseLabel = 'Delivery Lima/Callao';

  if (local && deliveryType === 'delivery') {
    rateKey = 'delivery_lima';
    baseLabel = 'Delivery Lima/Callao';
  } else if (local && deliveryType === 'agencia') {
    rateKey = 'agencia_lima';
    baseLabel = 'Agencia Shalom / Olva (Lima)';
  } else if (!local && deliveryType === 'delivery') {
    rateKey = 'delivery_provincia';
    baseLabel = `Courier a domicilio (${department})`;
  } else {
    rateKey = 'agencia_provincia';
    baseLabel = `Agencia Shalom / Olva (${department})`;
  }

  const baseCost = Number(tarifas[rateKey] ?? 12);
  const eta = tiempos[rateKey] || '2 a 4 días hábiles';
  const qualifiesFree = subtotal >= freeMin && subtotal > 0;

  return {
    cost: qualifiesFree ? 0 : baseCost,
    isFree: qualifiesFree,
    label: baseLabel,
    eta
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
  lines.push(
    `• Modalidad: ${customer.tipo_entrega === 'agencia' ? 'Recojo en Agencia (Shalom / Olva)' : 'Delivery a domicilio'}`
  );
  lines.push(
    `• ${customer.tipo_entrega === 'agencia' ? 'Agencia preferida' : 'Dirección'}: ${customer.direccion}`
  );
  lines.push(`• Método de pago: ${customer.metodo_pago}`);

  lines.push('');
  lines.push('-----------------------------------');
  lines.push(`Subtotal prendas: ${formatCurrency(totals.subtotal, symbol)}`);
  if (totals.savings > 0) {
    lines.push(`Ahorro en ofertas: -${formatCurrency(totals.savings, symbol)}`);
  }
  lines.push(
    `Envío (${totals.shippingLabel}): ${totals.isFreeShipping ? 'GRATIS' : formatCurrency(totals.shippingCost, symbol)}`
  );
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
