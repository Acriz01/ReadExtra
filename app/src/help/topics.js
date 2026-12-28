// The order of the guide. The texts are in the file of each language; `on`
// keeps a topic to one kind of device and `go` names the place it leads to.
export const TOPICS = [
    { group: 'start', items: [
        { id: 'add', icon: 'folder', go: 'settings' },
        { id: 'formats', icon: 'format' },
        { id: 'pages', icon: 'reading' },
    ] },
    { group: 'find', items: [
        { id: 'search', icon: 'search' },
        { id: 'progress', icon: 'history' },
        { id: 'shelves', icon: 'shelf' },
        { id: 'favourites', icon: 'heart' },
        { id: 'sort', icon: 'sort' },
        { id: 'edit', icon: 'edit' },
        { id: 'delete', icon: 'trash', go: 'advanced' },
    ] },
    { group: 'read', items: [
        { id: 'layout', icon: 'text' },
        { id: 'toc', icon: 'bookmark' },
        { id: 'inside', icon: 'search' },
        { id: 'convert', icon: 'convert' },
        { id: 'pictures', icon: 'image' },
        { id: 'pdf', icon: 'format' },
        { id: 'comics', icon: 'image' },
    ] },
    { group: 'listen', items: [
        { id: 'translate', icon: 'translate' },
        { id: 'packs', icon: 'download', go: 'packs' },
        { id: 'speech', icon: 'speak' },
    ] },
    { group: 'look', items: [
        { id: 'style', icon: 'palette', go: 'styles' },
        { id: 'language', icon: 'globe', go: 'languages' },
        { id: 'keys', icon: 'keyboard', on: 'desktop' },
    ] },
    { group: 'more', items: [
        { id: 'cloud', icon: 'cloud', go: 'cloud' },
        { id: 'plugins', icon: 'plugin', go: 'plugins' },
        { id: 'privacy', icon: 'shield' },
    ] },
    { group: 'trouble', items: [
        { id: 'missing', icon: 'all' },
        { id: 'broken', icon: 'warn' },
        { id: 'silent', icon: 'speak' },
        { id: 'report', icon: 'history', go: 'log' },
        { id: 'update', icon: 'refresh', go: 'settings' },
    ] },
]
