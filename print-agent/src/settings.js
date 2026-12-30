'use strict';

const $ = (id) => document.getElementById(id);
const status = (text, ok) => {
  $('status').textContent = text;
  $('status').className = ok ? 'ok' : 'bad';
};

function fill(select, printers, chosen) {
  select.replaceChildren();
  const none = document.createElement('option');
  none.value = '';
  none.textContent = 'الطابعة الافتراضية للكمبيوتر';
  select.append(none);
  for (const printer of printers) {
    const option = document.createElement('option');
    option.value = printer.name;
    option.textContent = printer.displayName + (printer.isDefault ? ' (الافتراضية)' : '');
    select.append(option);
  }
  if (chosen && !printers.some((printer) => printer.name === chosen)) {
    const missing = document.createElement('option');
    missing.value = chosen;
    missing.textContent = `${chosen} (مش متوصلة دلوقتي)`;
    select.append(missing);
  }
  select.value = chosen || '';
}

function current() {
  return {
    kitchenPrinter: $('kitchen').value,
    customerPrinter: $('customer').value,
    autoKitchen: $('autoKitchen').checked,
    autoCustomer: $('autoCustomer').checked,
    openAtLogin: $('openAtLogin').checked,
    paperWidth: Number($('paperWidth').value),
    scale: Number($('scale').value),
    sideMargin: Number($('sideMargin').value),
  };
}

for (const button of document.querySelectorAll('[data-step]')) {
  button.addEventListener('click', () => {
    const [id, step] = button.dataset.step.split(':');
    const input = $(id);
    const next = Number(input.value) + Number(step);
    input.value = String(Math.min(Number(input.max), Math.max(Number(input.min), next)));
  });
}

async function start() {
  const { settings, printers, version } = await window.agentSettings.load();
  fill($('kitchen'), printers, settings.kitchenPrinter);
  fill($('customer'), printers, settings.customerPrinter);
  $('autoKitchen').checked = settings.autoKitchen;
  $('autoCustomer').checked = settings.autoCustomer;
  $('openAtLogin').checked = settings.openAtLogin;
  $('paperWidth').value = String(settings.paperWidth);
  $('scale').value = String(settings.scale);
  $('sideMargin').value = String(settings.sideMargin);
  $('version').textContent = `الإصدار ${version}`;
  if (!printers.length) status('مفيش طابعات متعرّفة على الكمبيوتر. وصّل الطابعة وسطّب التعريف بتاعها.', false);
}

for (const button of document.querySelectorAll('[data-test]')) {
  button.addEventListener('click', async () => {
    status('جارٍ طباعة ورقة تجربة…', true);
    const result = await window.agentSettings.test(button.dataset.test, current());
    status(result.ok ? `اتطبعت ورقة التجربة على ${result.printer}.` : result.error, result.ok);
  });
}

$('save').addEventListener('click', async () => {
  await window.agentSettings.save(current());
  status('اتحفظت الإعدادات.', true);
});

start().catch((error) => status(String(error), false));
