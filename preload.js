'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('kb', {
  // docs
  listDocs:   ()              => ipcRenderer.invoke('docs:list'),
  readDoc:    (name)          => ipcRenderer.invoke('docs:read', name),
  statDoc:    (name)          => ipcRenderer.invoke('docs:stat', name),
  importDocs: ()              => ipcRenderer.invoke('docs:import'),
  deleteDoc:  (name)          => ipcRenderer.invoke('docs:delete', name),

  // indexing
  indexDoc:     (name)        => ipcRenderer.invoke('index:doc', name),
  indexStatus:  ()            => ipcRenderer.invoke('index:status'),

  // qa
  queryQA:    (question)      => ipcRenderer.invoke('qa:query', question),
  loadNotes:  (name)          => ipcRenderer.invoke('qa:load', name),
  saveNotes:  (name, entries) => ipcRenderer.invoke('qa:save', name, entries),

  // util
  dataDir:    ()              => ipcRenderer.invoke('dirs:data'),
});
