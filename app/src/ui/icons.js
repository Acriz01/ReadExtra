// Lucide icons (ISC licence), inlined at build time.
import { emblem } from './emblems.js'
import menu from 'lucide-static/icons/menu.svg'
import funnel from 'lucide-static/icons/funnel.svg'
import search from 'lucide-static/icons/search.svg'
import refresh from 'lucide-static/icons/refresh-cw.svg'
import reading from 'lucide-static/icons/book-open.svg'
import all from 'lucide-static/icons/library.svg'
import heart from 'lucide-static/icons/heart.svg'
import author from 'lucide-static/icons/user-round.svg'
import folder from 'lucide-static/icons/folder.svg'
import format from 'lucide-static/icons/file-text.svg'
import settings from 'lucide-static/icons/settings.svg'
import plus from 'lucide-static/icons/plus.svg'
import minus from 'lucide-static/icons/minus.svg'
import more from 'lucide-static/icons/ellipsis-vertical.svg'
import back from 'lucide-static/icons/arrow-left.svg'
import toc from 'lucide-static/icons/list.svg'
import bookmark from 'lucide-static/icons/bookmark.svg'
import speak from 'lucide-static/icons/headphones.svg'
import text from 'lucide-static/icons/a-large-small.svg'
import full from 'lucide-static/icons/maximize.svg'
import unfull from 'lucide-static/icons/minimize.svg'
import play from 'lucide-static/icons/play.svg'
import pause from 'lucide-static/icons/pause.svg'
import previous from 'lucide-static/icons/skip-back.svg'
import next from 'lucide-static/icons/skip-forward.svg'
import x from 'lucide-static/icons/x.svg'
import check from 'lucide-static/icons/check.svg'
import sort from 'lucide-static/icons/arrow-up-down.svg'
import grid from 'lucide-static/icons/layout-grid.svg'
import list from 'lucide-static/icons/rows-3.svg'
import left from 'lucide-static/icons/chevron-left.svg'
import right from 'lucide-static/icons/chevron-right.svg'
import shelf from 'lucide-static/icons/tag.svg'
import plugin from 'lucide-static/icons/puzzle.svg'
import timer from 'lucide-static/icons/timer.svg'
import info from 'lucide-static/icons/info.svg'
import select from 'lucide-static/icons/square-check.svg'
import undo from 'lucide-static/icons/rotate-ccw.svg'
import edit from 'lucide-static/icons/pencil.svg'
import trash from 'lucide-static/icons/trash-2.svg'
import source from 'lucide-static/icons/server.svg'
import download from 'lucide-static/icons/download.svg'
import copy from 'lucide-static/icons/copy.svg'
import marker from 'lucide-static/icons/highlighter.svg'
import translate from 'lucide-static/icons/languages.svg'
import cloud from 'lucide-static/icons/cloud.svg'
import image from 'lucide-static/icons/image.svg'
import history from 'lucide-static/icons/history.svg'
import globe from 'lucide-static/icons/globe.svg'
import help from 'lucide-static/icons/circle-help.svg'
import palette from 'lucide-static/icons/palette.svg'
import warn from 'lucide-static/icons/triangle-alert.svg'
import keyboard from 'lucide-static/icons/keyboard.svg'
import shield from 'lucide-static/icons/shield-check.svg'
import convert from 'lucide-static/icons/arrow-left-right.svg'
import moon from 'lucide-static/icons/sun-moon.svg'
import sideshut from 'lucide-static/icons/panel-left-close.svg'
import sideopen from 'lucide-static/icons/panel-left-open.svg'
import wrench from 'lucide-static/icons/wrench.svg'

const icons = {
    menu, search, funnel, refresh, reading, all, heart, author, folder, format, settings, plus, minus, more, back, toc, bookmark,
    speak, text, full, unfull, play, pause, previous, next, x, check, sort, grid, list, left, right, shelf, plugin,
    timer, info, select, undo, edit, trash, source, download, copy, marker, wrench, translate, cloud, image, history,
    globe, help, palette, warn, keyboard, shield, convert, moon, sideshut, sideopen,
}
const parsed = {}

export const icon = (name, className = '') => {
    parsed[name] ??= new DOMParser().parseFromString(icons[name], 'image/svg+xml').documentElement
    const svg = document.importNode(emblem(document.documentElement.dataset.style, name) ?? parsed[name], true)
    svg.setAttribute('class', `icon ${className}`)
    svg.dataset.symbol = name
    svg.setAttribute('aria-hidden', 'true')
    svg.removeAttribute('width')
    svg.removeAttribute('height')
    return svg
}
