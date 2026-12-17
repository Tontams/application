// Logique unique de changement de statut d'une commande.
// Utilisée par /api/orders et /api/deliveries pour garder les deux statuts
// (status et delivery_status) cohérents, restituer le stock à l'annulation
// et tracer chaque étape — le tout dans une seule transaction.
const db = require('../db/database');
const { fail } = require('./http');

const ORDER_STATUSES = ['en_attente', 'confirmee', 'en_preparation', 'en_livraison', 'livree', 'annulee'];
const DELIVERY_STATUSES = ['NON_LIVRE', 'EN_COURS', 'LIVRE'];

const DELIVERY_LABELS = { NON_LIVRE: 'Non livrée', EN_COURS: 'En cours de livraison', LIVRE: 'Livrée' };

const stmt = {
  get: db.prepare('SELECT * FROM orders WHERE id = ?'),
  update: db.prepare(`UPDATE orders SET status = ?, delivery_status = ?, updated_at = datetime('now') WHERE id = ?`),
  items: db.prepare('SELECT product_id, quantity FROM order_items WHERE order_id = ?'),
  restock: db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?'),
  paid: db.prepare(`SELECT COUNT(*) AS c FROM payments WHERE order_id = ? AND status = 'reussi'`),
  track: db.prepare('INSERT INTO delivery_tracking (order_id, status, note) VALUES (?, ?, ?)'),
};

/** delivery_status induit par un statut de commande. */
function deliveryFor(status, current) {
  if (status === 'en_livraison') return 'EN_COURS';
  if (status === 'livree') return 'LIVRE';
  if (status === 'annulee') return current === 'LIVRE' ? 'LIVRE' : 'NON_LIVRE';
  return 'NON_LIVRE';
}

/** statut de commande induit par un delivery_status. */
function statusFor(deliveryStatus, current) {
  if (deliveryStatus === 'EN_COURS') return 'en_livraison';
  if (deliveryStatus === 'LIVRE') return 'livree';
  // Retour à NON_LIVRE : la commande redevient "confirmée" si elle était en route ou livrée.
  return ['en_livraison', 'livree'].includes(current) ? 'confirmee' : current;
}

/**
 * Applique un changement de statut.
 * @param {number} orderId
 * @param {{status?: string, deliveryStatus?: string, note?: string}} change
 */
const applyStatus = db.transaction((orderId, { status, deliveryStatus, note }) => {
  const order = stmt.get.get(orderId);
  if (!order) fail(404, 'Commande introuvable.');
  if (order.status === 'annulee') fail(409, 'Cette commande est annulée : son statut ne peut plus changer.');

  let newStatus = order.status;
  let newDelivery = order.delivery_status;
  if (status) {
    if (!ORDER_STATUSES.includes(status)) fail(400, 'Statut invalide.');
    newStatus = status;
    newDelivery = deliveryFor(status, order.delivery_status);
  } else if (deliveryStatus) {
    if (!DELIVERY_STATUSES.includes(deliveryStatus)) fail(400, 'Statut de livraison invalide.');
    newDelivery = deliveryStatus;
    newStatus = statusFor(deliveryStatus, order.status);
  }
  if (newStatus === order.status && newDelivery === order.delivery_status) return order;

  let autoNote = deliveryStatus ? `Statut livraison : ${DELIVERY_LABELS[deliveryStatus]}` : null;
  if (newStatus === 'annulee') {
    for (const it of stmt.items.all(orderId)) stmt.restock.run(it.quantity, it.product_id);
    autoNote = 'Commande annulée, stock restitué.';
    if (stmt.paid.get(orderId).c > 0) autoNote += ' Paiement reçu : remboursement à effectuer.';
  }

  stmt.update.run(newStatus, newDelivery, orderId);
  stmt.track.run(orderId, newStatus, note || autoNote);
  return stmt.get.get(orderId);
});

module.exports = { applyStatus, ORDER_STATUSES, DELIVERY_STATUSES };
