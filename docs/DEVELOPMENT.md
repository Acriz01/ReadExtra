# 開發說明

## 結構

三個平台共用 `app/src` 的介面與閱讀程式，外面各包一層。

| 位置 | 內容 |
| --- | --- |
| `app/src/library` | 掃描結果合併、搜尋、讀取書名與封面 |
| `app/src/book` | 開啟各種格式、純文字分章、書內搜尋、分句 |
| `app/src/ui` | 畫面。`reflow.js` 顯示 EPUB、MOBI、AZW3、TXT；`pdf-viewer.js` 顯示 PDF |
| `app/src/speech` | 朗讀 |
| `app/src/plugins` | 外掛 |
| `app/src/platform` | 共用程式與各平台之間唯一的接點 |
| `app/src/translate` | 翻譯：語言判斷、模組下載、引擎、譯文存檔 |
| `app/src/cloud` | 備份與同步。`merge.js` 是合併規則，`places.js` 是存放位置 |
| `app/src/i18n` | 介面文字，八種語言 |
| `app/vendor/bergamot` | Firefox 的翻譯引擎，沒有修改 |
| `app/vendor/foliate-js` | 排版引擎。修改過的地方標有 `ReadExtra` |
| `desktop` | Windows 與 macOS 外殼（Electron） |
| `android` | Android 外殼與背景朗讀服務（Java） |
| `plugins` | 範例外掛的原始碼 |

使用者資料存放在：Windows `%APPDATA%\ReadExtra\library`，macOS `~/Library/Application Support/ReadExtra/library`，Android 在 App 內部空間。更新程式不會影響這些資料。

## 指令

需要 Node.js 22 以上。

```
npm install
npm start               # 在電腦上執行
npm test                # 邏輯測試
npm run pack:win        # 產生 release/ReadExtra-版本-win
npm run pack:mac        # 產生 release/ReadExtra-版本-mac
npm run pack:android    # 產生 release/ReadExtra-版本-android.apk（Linux）
npm run pack:plugins    # 產生 release/plugins（Linux 或 macOS）
```

- 實機流程測試：`ELECTRON=<electron 執行檔> BOOKS=<測試書資料夾> node tests/e2e.mjs`
- 翻譯、編輯、備份的測試：先執行 `node tests/mock-server.mjs`（代替 Google 和 Mozilla 的伺服器），再執行 `ELECTRON=… FOREIGN=<外文書資料夾> node tests/e2e-translate.mjs`
- 在非 Mac 電腦上打包 macOS 版時，把環境變數 `RCODESIGN` 指向 [rcodesign](https://github.com/indygreg/apple-platform-rs)，否則 M 系列 Mac 無法啟動。
- Android 打包需要 JDK、`aapt2`、`dalvik-exchange`、`zipalign`、`apksigner`，並把 `ANDROID_JAR` 指向 API 34 的 `android.jar`。

## 發佈新版本

1. 修改 `package.json` 和三份 README 的版本號，執行 `npm install` 更新 `package-lock.json`。
2. 執行測試，打包各平台。
3. 提交並推送原始碼。
4. 在 GitHub 的 Releases 頁面新增一版，標籤用 `v版本號`，附上三個平台的檔案、`release/plugins` 和 `release/translation-packs` 裡的檔案。

打包好的程式不要提交到倉庫：Windows 和 macOS 的檔案超過 GitHub 單檔 100 MiB 的上限，推送會被拒絕。

## 連線

程式平常不連線。只有這幾種情況會：下載翻譯模組（Mozilla 的伺服器）、使用者開啟的備份與同步（Google）、使用者安裝的外掛。

- 模組清單：`https://firefox.settings.services.mozilla.com/v1/buckets/main/collections/translations-models-v2/records`，每個檔案下載後都會核對清單上的 SHA-256。這是 Firefox 使用的公開伺服器，不是為 ReadExtra 提供的服務，將來可能改變；到時可以改用自己的伺服器，格式相同即可（`app/src/translate/packs.js` 開頭的兩個網址）。
- 引擎 `app/vendor/bergamot` 來自 Mozilla（v0.6.0，MPL-2.0），支援版本 3 以下的模型。
- Google 連線編號的申請方式在 [GOOGLE-DRIVE.md](GOOGLE-DRIVE.md)。

## 檔名

中文檔案一律用 `zh-Hant`、`zh-Hans`。`release` 裡的 `locales/zh-TW.pak`、`zh-CN.pak` 是 Chromium 自己的檔案，名稱不能改，否則程式讀不到系統語言。

## 簽章金鑰

`signing` 資料夾裡是 Android 的簽章金鑰和密碼。每個版本都要用同一把金鑰，手機才能直接更新。請備份，不要公開，也不要上傳到 GitHub。

倉庫裡沒有這個資料夾。在新的電腦上打包 Android 版之前，要先把備份放回 `signing`。
