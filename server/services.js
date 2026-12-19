import { getStore } from './db.js';
import { localDateString } from './utils.js';

const ALLOWED_SETTING_KEYS = [
  'store_name',
  'store_handle',
  'tagline',
  'whatsapp',
  'staff_pin',
  'auto_record_hpp',
  'store_address',
  'open_hours',
];

export { localDateString };

export function getDriverName() {
  return getStore().driver;
}

export async function checkSchemaReady() {
  return getStore().checkSchemaReady();
}

export async function getAllSettings() {
  return getStore().getAllSettings();
}

export async function getPublicSettings() {
  const all = await getAllSettings();
  const { staff_pin: _hiddenPin, ...publicOnly } = all;
  return publicOnly;
}

export async function updateSettings(updates) {
  return getStore().updateSettings(updates, ALLOWED_SETTING_KEYS);
}

export async function listMenus(opts) {
  return getStore().listMenus(opts);
}

export async function getMenuById(id) {
  return getStore().getMenuById(id);
}

export async function createMenu(data) {
  return getStore().createMenu(data);
}

export async function updateMenu(id, data) {
  return getStore().updateMenu(id, data);
}

export async function deleteMenu(id) {
  return getStore().deleteMenu(id);
}

export async function getOrderById(id) {
  return getStore().getOrderById(id);
}

export async function listOrders(opts) {
  return getStore().listOrders(opts);
}

export async function createOrder(payload) {
  return getStore().createOrder(payload);
}

export async function updateOrder(id, updates) {
  return getStore().updateOrder(id, updates);
}

export async function createFinanceEntry(data) {
  return getStore().createFinanceEntry(data);
}

export async function deleteFinanceEntry(id) {
  return getStore().deleteFinanceEntry(id);
}

export async function getFinanceReport(opts) {
  return getStore().getFinanceReport(opts);
}

export async function findDuplicateWarnings(drafts) {
  return getStore().findDuplicateWarnings(drafts);
}
