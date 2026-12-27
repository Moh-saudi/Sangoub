'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// Only Sangoub's own pages get the printer.
if (location.origin === 'https://sangoub.el7lm.com') {
  const flag = process.argv.find((arg) => arg.startsWith('--sangoub-printer-version='));
  contextBridge.exposeInMainWorld('sangoubPrinter', {
    version: flag ? flag.split('=')[1] : '',
    settings: () => ipcRenderer.invoke('agent:settings'),
    print: (job) => ipcRenderer.invoke('agent:print', {
      html: String(job?.html ?? ''),
      role: job?.role === 'kitchen' ? 'kitchen' : 'customer',
      title: String(job?.title ?? ''),
    }),
  });
}
