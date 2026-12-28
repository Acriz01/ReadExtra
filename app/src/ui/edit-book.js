// Changing how a book is shown: title, author, cover. The file stays as it is.
import { t } from '../i18n/index.js'
import { store } from '../store.js'
import { platform } from '../platform/index.js'
import { shrinkImage, toBase64 } from '../library/metadata.js'
import { cover } from './cover.js'
import { button, h, sheet, toast } from './dom.js'

export const pickImage = () => platform.pickImage ? platform.pickImage() : new Promise(resolve => {
    const input = h('input', { type: 'file', accept: 'image/*', onChange: () => resolve(input.files[0] ?? null), onCancel: () => resolve(null) })
    input.click()
})

export const editBook = (id, { onRestore }) => {
    const book = store.get(id)
    let picture = null, url
    const frame = h('div.edit-cover', {}, cover(book))
    const take = async blob => {
        if (!blob) return
        const small = await shrinkImage(blob).catch(() => null)
        if (!small) return toast(t('edit.noimage'))
        picture = small
        URL.revokeObjectURL(url)
        url = URL.createObjectURL(small)
        frame.replaceChildren(h('div.cover', {}, h('img', { src: url, alt: '' })))
    }
    const title = h('input.field', { value: book.t, autocomplete: 'off', required: true })
    const author = h('input.field', { value: book.a, autocomplete: 'off' })
    const form = h('form.edit-book', {
        onSubmit: async e => {
            e.preventDefault()
            const name = title.value.trim()
            if (!name) return title.focus()
            let version
            if (picture) {
                await platform.saveCover(id, await toBase64(picture))
                version = Date.now() % 1e9
            }
            store.edit(id, { title: name, author: author.value.trim(), cover: version })
            dialog.close()
            toast(t('saved'))
        },
        onPaste: e => {
            const file = [...e.clipboardData.files].find(f => f.type.startsWith('image/'))
            if (file) { e.preventDefault(); take(file) }
        },
        onDragover: e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); e.stopPropagation() } },
        onDrop: e => {
            const file = [...e.dataTransfer.files].find(f => f.type.startsWith('image/'))
            e.preventDefault()
            e.stopPropagation()
            take(file)
        },
    },
    h('div.edit-side', {}, frame, button('image', t('edit.picture'), async () => take(await pickImage()))),
    h('div.edit-fields', {},
        h('label', {}, h('span', {}, t('sort.title')), title), h('label', {}, h('span', {}, t('sort.author')), author),
        h('p.hint', {}, t('edit.hint'), platform.kind === 'desktop' && ' ' + t('edit.hint.paste')),
        h('div.actions', {}, (book.own || book.ownCover) && button('undo', t('edit.restore'), () => {
            store.unedit(id)
            dialog.close()
            onRestore()
            toast(t('edit.restored'))
        }), h('button.btn.primary', { type: 'submit' }, t('save')))))
    const dialog = sheet(t('edit'), form, { onClose: () => URL.revokeObjectURL(url) })
}
