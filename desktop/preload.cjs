const { contextBridge, ipcRenderer, webUtils } = require('electron')

const on = channel => callback => { ipcRenderer.on(channel, (_, ...args) => callback(...args)) }

contextBridge.exposeInMainWorld('rxDesktop', {
    os: process.platform,
    save: (name, text) => ipcRenderer.sendSync('save', name, text),
    remove: name => ipcRenderer.sendSync('remove', name),
    saveCover: (id, base64) => ipcRenderer.invoke('save-cover', id, base64),
    deleteCovers: ids => ipcRenderer.invoke('delete-covers', ids),
    pickFolder: title => ipcRenderer.invoke('pick-folder', title),
    pickPlugin: title => ipcRenderer.invoke('pick-plugin', title),
    watch: folders => ipcRenderer.invoke('watch', folders),
    showInFolder: path => ipcRenderer.invoke('show-in-folder', path),
    deleteFiles: (paths, forever) => ipcRenderer.invoke('delete-files', paths, forever),
    openExternal: url => ipcRenderer.invoke('open-external', url),
    fullscreen: value => ipcRenderer.invoke('fullscreen', value),
    keepAwake: value => ipcRenderer.invoke('keep-awake', value),
    setDark: value => ipcRenderer.invoke('set-dark', value),
    request: options => ipcRenderer.invoke('request', options),
    download: options => ipcRenderer.invoke('download', options),
    fetchTo: options => ipcRenderer.invoke('fetch-to', options),
    writeData: (name, bytes) => ipcRenderer.invoke('write-data', name, bytes),
    cloud: {
        list: folder => ipcRenderer.invoke('cloud-list', folder),
        read: (folder, name) => ipcRenderer.invoke('cloud-read', folder, name),
        write: (folder, name, bytes) => ipcRenderer.invoke('cloud-write', folder, name, bytes),
        remove: (folder, name) => ipcRenderer.invoke('cloud-remove', folder, name),
    },
    signIn: options => ipcRenderer.invoke('sign-in', options),
    cancelSignIn: () => ipcRenderer.invoke('cancel-sign-in'),
    pathOf: file => webUtils.getPathForFile(file),
    ready: () => ipcRenderer.send('ready'),
    onFoldersChanged: on('folders-changed'),
    onOpenFile: on('open-file'),
    onFullscreen: on('fullscreen'),
    onFocus: on('focus'),
    onFetchProgress: on('fetch-progress'),
})
