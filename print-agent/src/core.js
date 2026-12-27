'use strict';

/** Plain helpers of the print agent, kept apart from Electron so they can be tested. */

const SITE = 'https://sangoub.el7lm.com';
const DASHBOARD_URL = `${SITE}/merchant`;
const BLANK_URL = `${SITE}/print-blank.html`;

const DEFAULT_SETTINGS = Object.freeze({
  kitchenPrinter: '',
  customerPrinter: '',
  autoKitchen: true,
  autoCustomer: false,
  openAtLogin: true,
});

/** Settings read from disk, with anything missing or wrong set to its default. */
function normalizeSettings(raw) {
  const value = raw && typeof raw === 'object' ? raw : {};
  const text = (key) => (typeof value[key] === 'string' ? value[key].slice(0, 200) : DEFAULT_SETTINGS[key]);
  const flag = (key) => (typeof value[key] === 'boolean' ? value[key] : DEFAULT_SETTINGS[key]);
  return {
    kitchenPrinter: text('kitchenPrinter'),
    customerPrinter: text('customerPrinter'),
    autoKitchen: flag('autoKitchen'),
    autoCustomer: flag('autoCustomer'),
    openAtLogin: flag('openAtLogin'),
  };
}

/**
 * The printer for a ticket: the one chosen for its role, else the other
 * chosen one, else the computer's default printer.
 */
function pickPrinter(settings, role, printers) {
  const names = new Set(printers.map((printer) => printer.name));
  const wanted = role === 'kitchen'
    ? [settings.kitchenPrinter, settings.customerPrinter]
    : [settings.customerPrinter, settings.kitchenPrinter];
  for (const name of wanted) {
    if (name && names.has(name)) return { name };
  }
  if (wanted.some(Boolean)) {
    return { error: `الطابعة "${wanted.find(Boolean)}" مش متوصلة بالكمبيوتر. شغّلها أو اختار طابعة تانية من الإعدادات.` };
  }
  const fallback = printers.find((printer) => printer.isDefault) || printers[0];
  return fallback ? { name: fallback.name } : { error: 'مفيش طابعة متعرّفة على الكمبيوتر.' };
}

/** Only Sangoub's own pages may use the printer. */
function isSangoubUrl(url) {
  try {
    return new URL(url).origin === SITE;
  } catch {
    return false;
  }
}

/** Paper length for a ticket of the given height in CSS pixels, in microns. */
function pageHeightMicrons(heightPx) {
  const mm = Math.ceil((Number(heightPx) || 0) * 25.4 / 96) + 2;
  return Math.min(Math.max(mm, 40), 2000) * 1000;
}

module.exports = {
  SITE, DASHBOARD_URL, BLANK_URL, DEFAULT_SETTINGS,
  normalizeSettings, pickPrinter, isSangoubUrl, pageHeightMicrons,
};
