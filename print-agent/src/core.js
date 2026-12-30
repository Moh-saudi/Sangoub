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
  // The paper as the printer really prints it: its width, a zoom for a
  // printer that prints larger or smaller than asked, and the clear edge on
  // each side.
  paperWidth: 80,
  scale: 100,
  sideMargin: 4,
});

const PAPER_WIDTHS = Object.freeze([80, 72, 58]);
const SCALE_RANGE = Object.freeze([50, 150]);
const MARGIN_RANGE = Object.freeze([0, 15]);

/** Settings read from disk, with anything missing or wrong set to its default. */
function normalizeSettings(raw) {
  const value = raw && typeof raw === 'object' ? raw : {};
  const text = (key) => (typeof value[key] === 'string' ? value[key].slice(0, 200) : DEFAULT_SETTINGS[key]);
  const flag = (key) => (typeof value[key] === 'boolean' ? value[key] : DEFAULT_SETTINGS[key]);
  const number = (key, [min, max]) => {
    const n = Number(value[key]);
    return Number.isFinite(n) && n >= min && n <= max ? Math.round(n) : DEFAULT_SETTINGS[key];
  };
  const width = Number(value.paperWidth);
  return {
    kitchenPrinter: text('kitchenPrinter'),
    customerPrinter: text('customerPrinter'),
    autoKitchen: flag('autoKitchen'),
    autoCustomer: flag('autoCustomer'),
    openAtLogin: flag('openAtLogin'),
    paperWidth: PAPER_WIDTHS.includes(width) ? width : DEFAULT_SETTINGS.paperWidth,
    scale: number('scale', SCALE_RANGE),
    sideMargin: number('sideMargin', MARGIN_RANGE),
  };
}

/**
 * Styles laid over every ticket so it fits the paper as set: the page is
 * the paper's width, with the margin clear on each side, zoomed as set.
 */
function ticketStyle(settings) {
  const { paperWidth, scale, sideMargin } = normalizeSettings(settings);
  const zoom = scale / 100;
  // The zoom also enlarges the width, so the width is set before it.
  const width = (paperWidth / zoom).toFixed(2);
  const margin = (sideMargin / zoom).toFixed(2);
  return [
    `@page { size: ${paperWidth}mm auto; margin: 0; }`,
    `html { zoom: ${zoom}; }`,
    `html, body { margin: 0 !important; }`,
    `body { width: ${width}mm !important; max-width: none !important; box-sizing: border-box !important; padding: 0 ${margin}mm !important; overflow: hidden; }`,
  ].join('\n');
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
  PAPER_WIDTHS, normalizeSettings, pickPrinter, isSangoubUrl, pageHeightMicrons, ticketStyle,
};
