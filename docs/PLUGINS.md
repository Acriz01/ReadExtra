# 製作外掛

外掛是一個 `.zip`，裡面至少有 `plugin.json`。只提供翻譯的語言包可以直接用一個 `.json` 檔。安裝位置：設定 → 進階 → 外掛 → 從檔案安裝，或從網址安裝。

外掛規格在 1.0 之前可能會改變。

## 語言包

1. 從 [Releases 頁面](https://github.com/Acriz01/ReadExtra/releases)下載 `language-template.json`。
2. 修改 `id`（小寫英文、數字、點、減號）、`name`、`code`（語言代碼，例如 `it`）。
3. 翻譯 `texts` 裡每一行右邊的文字。大括號內的字（例如 `{n}`）要保留。沒有翻譯的項目會顯示英文。

內建語言的檔案在 `app/src/i18n`。中文的檔名用 `zh-Hant`（繁體）和 `zh-Hans`（簡體），不使用地區代碼，因為使用者來自不同地區。

## 有程式的外掛

```
my-plugin.zip
├─ plugin.json
└─ main.js
```

```json
{
  "id": "my-plugin",
  "name": "我的外掛",
  "version": "1.0.0",
  "author": "作者",
  "api": 1,
  "description": "一句話說明用途",
  "permissions": ["network", "library"],
  "main": "main.js",
  "settings": [
    { "key": "url", "label": "網址", "type": "url", "placeholder": "http://", "hint": "說明" },
    { "key": "fast", "label": "快速模式", "type": "toggle", "default": false }
  ]
}
```

`type` 可以是 `text`、`password`、`url`、`toggle`。使用者填寫的內容會出現在 `readextra.settings`。

程式在隔離的環境執行：沒有畫面、不能直接讀取檔案，也不能直接連網。所有功能都透過 `readextra` 物件。

| 功能 | 需要的權限 |
| --- | --- |
| `readextra.fetch(url, { method, headers, body })` 連線，不受跨網域限制。回傳 `status`、`ok`、`headers`、`text()`、`json()`、`bytes()` | `network` |
| `readextra.library.list()` 取得書單 | `library` |
| `readextra.library.update(id, { title, author })` 修改書庫顯示的書名、作者，不會改動書檔 | `library` |
| `readextra.library.addToShelf([id], '書庫名稱')` 加入書庫，沒有這個書庫時會自動建立 | `library` |
| `readextra.parseXML(text)` 解析 XML，回傳 `{ name, attributes, children, text }` | 無 |
| `readextra.toast('訊息')` 顯示短訊息 | 無 |

### 朗讀聲音

```js
readextra.voices.register({
    id: 'my-voice',
    name: '我的聲音',
    lang: 'zh-Hant',
    async speak({ text }) {
        const response = await readextra.fetch('http://127.0.0.1:8880/speak', { method: 'POST', body: text })
        return { data: response.bytes(), type: 'audio/mpeg' }
    },
})
```

每次傳入一個句子。ReadExtra 會提前要下一句，語速由播放器調整。

### 翻譯服務

```js
readextra.translators.register({
    id: 'my-translator',
    name: '我的翻譯',
    async translate({ texts, from, to }) {   // texts 是幾個段落；from、to 例如 'en'、'zh-Hant'
        const response = await readextra.fetch('http://127.0.0.1:5000/translate', { method: 'POST', body: JSON.stringify({ texts, from, to }) })
        return response.json()               // 同樣數量、同樣順序的譯文
    },
})
```

安裝後，閱讀畫面的「翻譯」會多出「翻譯服務」可以選。每次傳入最多 40 段。譯文由 ReadExtra 存檔，同一段不會再問第二次。

### 書庫來源

```js
readextra.sources.register({
    id: 'my-source',
    name: '我的書庫',
    async list(path) {            // 第一次開啟時 path 是空字串
        return { entries: [
            { name: '資料夾', path: '/folder' },
            { name: '書名', author: '作者', format: 'EPUB', filename: '書名.epub',
              download: { url: 'http://…/book.epub', headers: {} } },
        ] }
    },
    async search(query) { … },    // 可以省略
})
```

來源會出現在側邊選單的「其他來源」。下載的書存進第一個書籍資料夾裡的 `ReadExtra` 資料夾，之後就是一般的書。

### 書籍選單的功能

```js
readextra.commands.register({
    id: 'tag-by-author',
    title: '用作者建立書庫',
    async run(book) {             // { id, title, author, format, path }
        if (book.author) await readextra.library.addToShelf([book.id], book.author)
    },
})
```

## 翻譯模組檔

在「設定 → 進階 → 本地翻譯模組 → 從檔案安裝」使用的 `.zip`，裡面是 Bergamot 格式的模型和一個 `pack.json`：

```json
{
  "from": "en", "to": "zh-Hant", "version": "3.0",
  "files": { "model": "model.zst", "lex": "lex.zst", "srcvocab": "srcvocab.zst", "trgvocab": "trgvocab.zst" }
}
```

只有一個詞彙檔的模型，用 `"vocab"` 取代 `srcvocab` 和 `trgvocab`。副檔名是 `.zst` 時會自動解壓縮。
