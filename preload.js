'use strict'
const { contextBridge, ipcRenderer } = require('electron')
const call = name => async (...args) => {
  const { value, error } = await ipcRenderer.invoke(name, ...args)
  if (error) throw new Error(error)
  return value
}
const names = ['list', 'open', 'create', 'save', 'trash', 'image', 'addImage', 'windows', 'previews', 'record', 'export', 'show', 'aiInfo', 'aiSave', 'aiForget', 'aiStatus', 'aiModels', 'aiLogin', 'aiHelp']
contextBridge.exposeInMainWorld('api', {
  ...Object.fromEntries(names.map(n => [n, call(n)])),
  onRecorded: fn => ipcRenderer.on('recorded', (_, data) => fn(data)),
  onState: fn => ipcRenderer.on('state', (_, data) => fn(data)),
  update: { state: () => ipcRenderer.invoke('update:state'), check: () => ipcRenderer.invoke('update:check'), install: () => ipcRenderer.invoke('update:install'), on: fn => ipcRenderer.on('update:state', (_, data) => fn(data)) },
  bar: action => ipcRenderer.send('bar', action)
})
