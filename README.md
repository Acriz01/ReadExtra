繁體中文 | [简体中文](README.zh-Hans.md) | [English](README.en.md)

# ReadExtra

免費的本地電子書閱讀器，支援 Windows、macOS（M 系列晶片）和 Android。目前版本 0.3.3。

> [!WARNING]
> **這是早期版本**，功能只經過部分測試，使用時可能會遇到問題。遇到問題請到 [GitHub 回報](https://github.com/Acriz01/ReadExtra/issues)。

**[介紹與下載網頁](https://acriz01.github.io/ReadExtra/)**

![ReadExtra 的書庫](docs/assets/zh-Hant-glass.webp)

## 下載與安裝

檔案都在 [Releases 頁面](https://github.com/Acriz01/ReadExtra/releases)，選最新的版本。

| 裝置 | 檔案 | 安裝方式 |
| --- | --- | --- |
| Windows 10 以上（64 位元） | `ReadExtra-版本-win.zip` | 整個解壓縮，打開 `ReadExtra.exe` |
| macOS 13 以上（M 系列晶片） | `ReadExtra-版本-mac.zip` | 在 Mac 上解壓縮，打開 ReadExtra |
| Android 8 以上 | `ReadExtra-版本-android.apk` | 在手機上打開檔案，允許這個來源安裝應用程式 |

第一次打開時，系統可能會警告不認識這個開發者，因為 ReadExtra 沒有購買微軟和蘋果的開發者憑證：

- **Windows：** 按「其他資訊」，再按「仍要執行」。
- **Mac：** 打開「系統設定 → 隱私權與安全性」，往下捲，按「強制打開」。

更新時，Windows 和 Mac 用新版取代舊的程式，Android 直接安裝新的 APK。書庫、閱讀進度和設定都會保留。

### 用指令下載

Windows（在 PowerShell 執行）：

```powershell
$v = "0.3.3"
curl.exe -L -O "https://github.com/Acriz01/ReadExtra/releases/download/v$v/ReadExtra-$v-win.zip"
tar.exe -xf "ReadExtra-$v-win.zip"
& ".\ReadExtra-$v-win\ReadExtra.exe"
```

macOS（在終端機執行）：

```sh
v=0.3.3
curl -L -O "https://github.com/Acriz01/ReadExtra/releases/download/v$v/ReadExtra-$v-mac.zip"
unzip -q "ReadExtra-$v-mac.zip"
open "ReadExtra-$v-mac/ReadExtra.app"
```

下載原始碼並執行，需要 [Node.js](https://nodejs.org) 22 以上：

```sh
git clone https://github.com/Acriz01/ReadExtra.git
cd ReadExtra
npm install
npm start
```

把 `0.3.3` 換成想要的版本號，就能下載其他版本。Android 請直接用上面的 APK。

## 使用方式

1. 開啟後選擇放書的資料夾，只需要選一次。
2. 之後放進去的書會自動出現，刪掉的書會自動消失。電腦版會自動偵測；手機回到書庫時會自動檢查，也可以把清單往下拉來更新。
3. 點書就能閱讀。

ReadExtra 平常只讀取書檔，不會修改或刪除。只有兩個例外，都要你自己打開：[刪除書檔](#刪除書檔)，以及從 NAS 或 Calibre 外掛下載書（檔案會存進書籍資料夾裡的 `ReadExtra` 資料夾）。

忘記怎麼操作時，按側邊下方的問號（電腦也可以按 F1），打字就能查詢每一項功能。

支援格式：EPUB、PDF、TXT、MOBI、AZW3、AZW、PRC、FB2、CBZ。有版權保護（DRM）的書無法開啟。

介面語言：繁體中文、簡體中文、英文、日文、韓文、德文、法文、西班牙文。

### 搜尋

打出書名、作者或檔名的任何一部分就能找到，繁體和簡體通用，例如「銀河」會找到《银河漂流指南》。完全沒有結果時，也接受跳著打的字，例如「銀漂指」。

### 閱讀進度

翻開過的書，書封下方會有半透明的進度條和百分比。側邊的「正在閱讀」會列出所有翻開過的書。

### 介面風格

位置：設定 → 介面風格。有液態玻璃、Mac 風格、Win7 風格、簡潔、木書櫃、牛皮紙、水墨和點陣螢幕八種，每種都有淺色和深色。介面語言可以按側邊下方的地球圖示更換。

### 看圖片

點書裡的圖片可以放大。電腦用滾輪縮放、按住拖曳；手機用兩指縮放，圖片在頁面邊緣時可以長按打開。

### 自訂書庫

在側邊選單按「新增書庫」，建立科幻、教科書、論文等分類。一本書可以放進多個書庫。要一次加入多本時，電腦按住 Ctrl（Mac 是 ⌘）點選，手機長按書本。電腦也可以直接把書拖到書庫上。

### 編輯書名、作者、書封

按書本旁的「⋮」，選「編輯書名與書封」。修改只存在 ReadExtra 裡，不會動到檔案，隨時可以還原。

### 刪除書檔

想用 ReadExtra 整理資料夾時，到「設定 → 進階」打開「允許刪除書檔」。預設關閉，打開時會先警告。打開之後，書的選單和多選工具列會多出「刪除書檔」，會真的刪掉資料夾裡的檔案，每次都會再確認一次。

- **Windows 和 macOS：** 檔案會先移到資源回收筒或垃圾桶，可以救回來。沒有資源回收筒的位置（例如部分隨身碟和網路硬碟）會另外詢問。
- **Android：** 直接刪除，無法復原。

### 翻譯

閱讀時按「翻譯」，選「雙語對照」或「只看譯文」。PDF 的譯文會顯示在頁面旁邊。也可以選取一段文字，再按「翻譯」。

- 第一次使用某個語言時要下載翻譯模組（英文翻成繁體中文約 34 MB），之後不需要網路，書的內容也不會傳出去。
- 翻過的內容會存在這台裝置上，下次打開直接顯示，不會重新翻譯，也不會變。「先翻好整本書」可以一次翻完。「重新翻譯」會清掉這本書的譯文再翻一次。
- 模組來自 Firefox 的翻譯功能，適合看懂大意；小說的語氣和雙關語常常翻不好。想要更好的品質，可以安裝 `ai-translate` 外掛，使用自己電腦上的語言模型或線上服務。
- 模組的下載和移除在「設定 → 進階 → 本地翻譯模組」。無法下載時，可以從 [Releases 頁面](https://github.com/Acriz01/ReadExtra/releases)下載模組檔（例如 `en-to-zh-Hant.zip`）再安裝。

### 備份與同步

> [!CAUTION]
> **這是早期版本，備份與同步尚未經過測試，建議先不要使用。**

這個功能把你的**閱讀紀錄**另外存一份。換電腦、重灌，或在好幾台裝置上輪流讀時，紀錄就不會不見。預設關閉，位置在設定 → 進階 → 備份與同步。

- **會保存：** 閱讀進度、書籤、畫線、自訂書庫、最愛，以及你改過的書名、作者和書封。
- **不會保存：** 書檔本身。要在另一台裝置上讀同一本書，請自己把書檔放過去。只要是同一個檔案，就算檔名不同，紀錄也會自動接上。
- 這個功能不會刪除任何書。

**第一步：選模式**

| | 只備份 | 同步 |
| --- | --- | --- |
| 適合誰 | 只用一台裝置，怕電腦壞掉或要重灌 | 在兩台以上的裝置輪流讀 |
| 會做什麼 | 有打開 ReadExtra 的日子各存一份，保留最近 14 份 | 把每台裝置的紀錄合在一起，換一台就從最後讀到的地方接著讀 |
| 你要做什麼 | 需要時按「還原」，選要回到哪一天 | 每台裝置都要開啟，之後不用管它 |

**第二步：選存放位置**

| | 電腦上的資料夾 | Google 雲端硬碟 |
| --- | --- | --- |
| 哪些裝置能用 | 只有電腦 | 電腦和手機 |
| 要登入嗎 | 不用 | 要登入 Google |
| 事前準備 | 選一個由 Google 雲端硬碟、OneDrive 等程式自動同步的資料夾 | 目前要先申請一組連線編號，做法在 [docs/GOOGLE-DRIVE.md](docs/GOOGLE-DRIVE.md) |

使用同步時，所有裝置都要選同一種存放位置，不能一台選資料夾、另一台選 Google 雲端硬碟。選資料夾的話，每台電腦要選同一個雲端資料夾；換到另一台之前，先等雲端程式傳完。

設定好之後會自動執行，想馬上存一次可以按「立即執行」。

**換了新電腦，怎麼拿回紀錄？**

1. 在新電腦安裝 ReadExtra，把書檔放進書籍資料夾。
2. 打開「備份與同步」，選和以前一樣的模式和存放位置。
3. 以前用「同步」的話，紀錄會自動回來。以前用「只備份」的話，按「還原」，選標示「另一台裝置」的最新一份。

還原錯了，可以馬上按「復原」。

### 電腦快捷鍵

| 按鍵 | 功能 |
| --- | --- |
| ← →、空白鍵、PageUp、PageDown、滑鼠滾輪 | 翻頁 |
| F1 | 打開說明 |
| Ctrl + F | 搜尋（在書庫找書，在書裡找文字） |
| Ctrl + 加號、減號 | 放大、縮小文字；PDF 為縮放頁面 |
| F11 | 全螢幕 |
| F5 | 重新整理書庫 |
| Esc | 關閉面板、離開全螢幕 |

### 朗讀

電腦使用系統內建的聲音，手機使用系統的「文字轉語音」。手機關閉螢幕後會繼續朗讀，可以用通知、鎖定畫面或耳機按鍵控制。聽到不喜歡的聲音時，按朗讀列的「聲音」更換。開著「只看譯文」時會朗讀譯文，其他時候朗讀原文。

### 外掛

位置：設定 → 進階 → 外掛。範例外掛可以從 [Releases 頁面](https://github.com/Acriz01/ReadExtra/releases)下載：

| 檔案 | 功能 |
| --- | --- |
| `ai-translate.zip` | 用語言模型翻譯，包括自己電腦上的 LM Studio 和 Ollama |
| `deepl-translate.zip` | 用 DeepL 翻譯，需要自己的金鑰 |
| `libretranslate.zip` | 連接自己架設的 LibreTranslate |
| `webdav-library.zip` | 瀏覽並下載 NAS 裡的書（WebDAV） |
| `opds-catalog.zip` | 連接 Calibre 內容伺服器或其他 OPDS 書庫 |
| `openai-voice.zip` | 使用自己的語音服務朗讀 |
| `language-template.json` | 語言包範本，翻譯後即可安裝 |

自己寫外掛請看 [docs/PLUGINS.md](docs/PLUGINS.md)。

## 開發

專案結構、測試與打包方式請看 [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)。
