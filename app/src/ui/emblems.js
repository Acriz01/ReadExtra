// Keep the original action in the silhouette. Each environment adds a second
// ink and its own small detail within the same 24-unit drawing.
const marks = {
    rainforest: 'M1 5Q1 -1 8 0Q7 6 1 5ZM1 5L6 2',
    beach: 'M0 2Q2 -1 4 2T8 2M0 5Q2 2 4 5T8 5',
    reef: 'M4 7V1M4 4Q0 4 0 1M4 5Q8 5 8 2',
    deepsea: 'M1 3a2 2 0 1 0 4 0a2 2 0 1 0 -4 0M6 6a1 1 0 1 0 2 0a1 1 0 1 0 -2 0',
    space: 'M4 -1L5 2L8 3L5 4L4 7L3 4L0 3L3 2Z',
    custom: 'M0 6L3 2L5 4L7 1L9 6Z',
}
const actions = {
    reading: 'M12 20Q8 17 2 18V4Q7 3 12 6Q17 3 22 4V11M12 6V20M12 20L15 19M5 8L8 9',
    all: 'M3 4H7V20H3ZM10 3H14V20H10ZM17 4L20 3L22 10L19 11ZM3 15H7M10 7H14',
    heart: 'M12 21C9 19 2 13 2 8A5.5 5.5 0 0 1 12 5A5.5 5.5 0 0 1 22 8Q22 10 20 12M6 8Q6 6 8 6',
    author: 'M15.7 7A4.2 4.2 0 1 1 7.3 7A4.2 4.2 0 1 1 15.7 7M3 21V19Q3 14 10 14H13',
    folder: 'M3 9H22V12M13 20H4Q2 20 2 18V6Q2 4 4 4H9L12 7H20Q22 7 22 9',
    format: 'M14 21H5V3H14L20 9V12M14 3V9H20M8 12H14M8 16H11',
    shelf: 'M2 4H10V11H2ZM14 4H22V11H14ZM2 15H10V21H2Z',
    palette: 'M13 21C4 23 -2 11 6 5C13 -1 23 5 22 12L15 12Q11 12 13 17ZM6 11h.5M10 7h.5M16 7h.5',
}
const cache = new Map()
export function emblem(style, name) {
    if (!Object.hasOwn(marks, style) || !Object.hasOwn(actions, name)) return
    const key = style + '/' + name
    if (!cache.has(key)) {
        const template = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">' +
            '<path d="' + actions[name] + '"/><path class="accent-mark" transform="translate(14 14)" d="' + marks[style] + '"/></svg>'
        cache.set(key, new DOMParser().parseFromString(template, 'image/svg+xml').documentElement)
    }
    return cache.get(key)
}
