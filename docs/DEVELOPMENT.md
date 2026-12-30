# 開發說明

## 結構

三個平台共用 `app/src` 的介面與閱讀程式，外面各包一層。

| 位置 | 內容 |
| --- | --- |
| `app/src/library` | 掃描結果合併、搜尋、讀取書名與封面 |
| `app/src/book` | 開啟各種格式、純文字分章、書內搜尋、分句 |
| `app/src/ui` | 畫面。`reflow.js` 顯示 EPUB、MOBI、AZW3、TXT、Word；`pdf-viewer.js` 顯示 PDF |
| `app/src/speech` | 朗讀 |
| `app/src/plugins` | 外掛 |
| `app/src/platform` | 共用程式與各平台之間唯一的接點 |
| `app/src/book/word` | Word 檔轉成書頁。`docx.js` 讀新格式，`doc.js` 讀 2003 以前的格式，`numbers.js` 計算「一、（一）」這類自動編號，`math.js` 轉換公式，`book.js` 分章 |
| `app/src/book/across.js` | 把直排改成橫排：邊距、框線、標點跟著轉 |
| `app/src/translate` | 翻譯：語言判斷、模組下載、引擎、譯文存檔 |
| `app/src/cloud` | 備份與同步。`merge.js` 是合併規則，`places.js` 是存放位置 |
| `app/src/i18n` | 介面文字，八種語言 |
| `app/src/help` | 內建說明。`topics.js` 是順序，各語言的 `.json` 是內容，`[settings]` 這類方括號會換成按鈕當時的名稱 |
| `app/src/styles.css`、`looks.css`、`looks-more.css`、`looks-art.css`、`looks-studio.css`、`looks-nature.css`、`looks-ide.css` | 版面與三十八種介面風格。`styles.css` 就是「簡潔」，自然風格另有背景圖和圖示，時段、珊瑚礁互動與自訂照片由 ui/landscape.js 及相關模組管理。新增風格時，把名稱加進 `app/src/ui/settings.js` 的 `STYLES`（放在同一類的後面，每一類的第一個寫在 `GROUPS`，用風景圖的另外寫進 `SCENERY`）、八種語言檔的 `style.…` 和 `.view-…` 縮圖 |
| `app/src/ui/glass.js`、`dots.js` | 液態玻璃與 Mac 風格的邊緣折射、點陣數字與點陣背景 |
| `app/src/textures` | 木紋、紙張、水墨、Mac 與 Win7 風格的底圖，由程式產生 |
| `site` | 介紹網頁的文字、樣式和程式 |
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
npm run packs           # 下載內建的中英日翻譯模組到 app/packs（約 105 MB，不提交到倉庫）
npm start               # 在電腦上執行
npm test                # 邏輯測試
npm run pack:win        # 產生 release/ReadExtra-版本-win
npm run pack:mac        # 產生 release/ReadExtra-版本-mac
npm run pack:android    # 產生 release/ReadExtra-版本-android.apk（Linux）
npm run pack:plugins    # 產生 release/plugins（Linux 或 macOS）
npm run site            # 把 site 寫成 docs 裡的介紹網頁
```

- 書庫篩選與移除空資料夾的測試會自行建立測試書籍，執行 `ELECTRON=<electron 執行檔> node tests/e2e-filters.mjs`。
- 實機流程測試：`ELECTRON=<electron 執行檔> BOOKS=<測試書資料夾> node tests/e2e.mjs`
- 翻頁、捲動、漫畫、顏色、多選的測試：同樣的環境變數，執行 `node tests/e2e-reading.mjs`
- 直排書與圖片頁的翻頁方向、內容有沒有遺漏：會自行建立測試書籍，執行 `ELECTRON=<electron 執行檔> node tests/e2e-sides.mjs`
- Word 檔的編號、註腳、公式、表格、直排：會自行建立測試文件，執行 `ELECTRON=<electron 執行檔> node tests/e2e-word.mjs`
- 每種風格的文字是否清楚、書籍卡有沒有重疊、進度條、側邊欄收合的測試：同樣的環境變數，執行 `node tests/e2e-styles.mjs`
- 用手指翻頁的測試（每種格式）：同樣的環境變數，執行 `node tests/e2e-touch.mjs`
- 翻譯、編輯、備份的測試：先執行 `node tests/mock-server.mjs`（代替 Google 和 Mozilla 的伺服器），再執行 `ELECTRON=… FOREIGN=<外文書資料夾> node tests/e2e-translate.mjs`
- 在非 Mac 電腦上打包 macOS 版時，把環境變數 `RCODESIGN` 指向 [rcodesign](https://github.com/indygreg/apple-platform-rs)，否則 M 系列 Mac 無法啟動。
- Android 打包需要 JDK、`aapt2`、`dalvik-exchange`、`zipalign`、`apksigner`，並把 `ANDROID_JAR` 指向 API 34 的 `android.jar`。

## 發佈新版本

1. 修改 `package.json` 和三份 README 的版本號，執行 `npm install` 更新 `package-lock.json`。
2. 確認 `app/packs` 有內建的翻譯模組（沒有的話執行 `npm run packs`），執行測試，打包各平台，再執行 `npm run site` 更新介紹網頁的版本和檔案大小。
3. 提交並推送原始碼。
4. 在 GitHub 的 Releases 頁面新增一版，標籤用 `v版本號`，附上三個平台的檔案、`release/plugins` 和 `release/translation-packs` 裡的檔案。

打包好的程式不要提交到倉庫：Windows 和 macOS 的檔案超過 GitHub 單檔 100 MiB 的上限，推送會被拒絕。

### 手動更新

「設定 → 檢查更新」才會請求 https://api.github.com/repos/Acriz01/ReadExtra/releases?per_page=100 。普通推送、草稿或單獨的 Git 標籤不會產生安裝檔。正式版及 GitHub 標記為預發行的版本均可用，標籤使用 vX.Y.Z，按數字比較版本。每次需要測試更新時遞增版本，Android 的 versionCode 也必須變大。

上傳 ReadExtra-X.Y.Z-android.apk、ReadExtra-X.Y.Z-win.zip 或 ReadExtra-X.Y.Z-mac.zip。大小、GitHub 提供的 SHA-256、檔名與下載位置都要符合。桌面端的 ZIP 要保留同名根目錄，7z 供手動下載使用。自動更新會在可寫入的位置建立相鄰的新資料夾，原目錄不會刪除，舊捷徑也不會被替換。Android 使用同一把金鑰簽署，經系統安裝器確認，無需卸載。

首次使用這個功能需要先手動安裝含更新入口的版本。功能測試使用兩個不同版本，先在舊版開啟「設定」確認沒有自動查詢，再按「檢查更新」測試取消、下載與安裝。更新後確認書庫及進度仍在。

### 壓縮 Windows 版

打包前執行 `npm run packs`，已經有檔案也可重新壓縮。Node.js 具備 Zstandard 時會自動比較詞表的兩種壓縮結果。引擎不需要另裝套件。已發佈的安裝包不會隨原始碼變動。

用 7-Zip 壓縮打包後的資料夾。保留 ZIP 供介紹頁與現有下載指令使用，需要時可另外提供較小的 7z。以下在 release 目錄執行，將版本號換成當次建置的版本。每次使用新的封存檔名，避免舊檔殘留。

```sh
7z a -tzip -mm=Deflate -mx=9 ReadExtra-0.8.1-win.zip ReadExtra-0.8.1-win
7z t ReadExtra-0.8.1-win.zip
7z a -t7z -mx=7 -md=32m ReadExtra-0.8.1-win.7z ReadExtra-0.8.1-win
7z t ReadExtra-0.8.1-win.7z
```

## 介紹網頁

網頁在 `docs`：`index.html`（繁體中文）、`zh-Hans.html`、`en.html`，圖片在 `docs/assets`。不要直接改這些檔案，改 `site` 之後執行 `npm run site`。

第一次發佈：倉庫公開後，到 GitHub 的 Settings → Pages，Source 選「Deploy from a branch」，分支選 `main`，資料夾選 `/docs`。網址是 `https://acriz01.github.io/ReadExtra/`。下載按鈕會自動指向 Releases 頁面的最新版本。

## 刪除書檔

設定裡的開關存在 `settings.json` 的 `deleteFiles`。畫面以外，Windows、macOS 的 `desktop/backend.cjs` 和 Android 的 `Bridge.java` 都會自己再檢查一次開關，並且只接受書庫資料夾裡、副檔名是書的檔案。外掛沒有刪除檔案的功能。

## 連線

程式平常不連線。只有這幾種情況會：下載翻譯模組（Mozilla 的伺服器）、使用者開啟的備份與同步（Google）、使用者安裝的外掛。

- 模組清單：`https://firefox.settings.services.mozilla.com/v1/buckets/main/collections/translations-models-v2/records`，只用來查有哪些模組、版本和 SHA-256。
- 模組檔案：Mozilla 公開的模型倉庫 `https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/`，位置寫在 `db/models.json`。下載並解壓後，會核對清單上的 SHA-256。Firefox 自己用的下載伺服器會拒絕瀏覽器核心的請求（HTTP 406），所以不使用。
- 這些是公開的伺服器，不是為 ReadExtra 提供的服務，將來可能改變；到時可以改用自己的伺服器，格式相同即可（`app/src/translate/packs.js` 開頭的網址）。
- 執行 `npm run packs` 準備英翻繁中、簡中翻英及日翻英的模組。日翻中經英文中轉，繁簡在翻譯前後用 OpenCC 轉換。重跑指令也能重壓現有模組。發佈建置會驗證解壓後的 SHA-256，缺檔或損壞時停止打包。一般開發用的 `npm run build` 可省略模組。
- 引擎 `app/vendor/bergamot` 來自 Mozilla（v0.6.0，MPL-2.0），支援版本 3 以下的模型。
- Google 連線編號的申請方式在 [GOOGLE-DRIVE.md](GOOGLE-DRIVE.md)。

## 檔名

中文檔案一律用 `zh-Hant`、`zh-Hans`。`release` 裡的 `locales/zh-TW.pak`、`zh-CN.pak` 是 Chromium 自己的檔案，名稱不能改，否則程式讀不到系統語言。

## 簽章金鑰

`signing` 資料夾裡是 Android 的簽章金鑰和密碼。每個版本都要用同一把金鑰，手機才能直接更新。請備份，不要公開，也不要上傳到 GitHub。

倉庫裡沒有這個資料夾。在新的電腦上打包 Android 版之前，要先把備份放回 `signing`。
