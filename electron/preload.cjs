'use strict';

const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('vietlabelDesktop', {
  isElectron: true,
  platform: process.platform,
  version: '3.3.0',
});
