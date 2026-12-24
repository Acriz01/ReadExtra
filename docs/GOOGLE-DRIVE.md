# 連接 Google 雲端硬碟

Google 規定每個程式要先登記，拿到一組「用戶端編號」，使用者才能登入。這件事由開發者做一次就好，免費，大約十分鐘。填進程式後，一般使用者只要按「登入 Google」。

不想登記時，電腦版可以改選「電腦上的資料夾」，指定 Google 雲端硬碟程式會同步的資料夾，效果相同。手機版沒有這個選項。

## 申請步驟

在 [Google Cloud 主控台](https://console.cloud.google.com/) 操作，畫面可能是英文：

1. 建立一個專案（New project），名稱填 ReadExtra。
2. 到「API 和服務 → 程式庫」（APIs & Services → Library），搜尋 **Google Drive API**，按「啟用」（Enable）。
3. 到「Google Auth platform → 品牌」（Branding），按「開始」（Get started）。應用程式名稱填 ReadExtra，填自己的電子郵件，目標對象選「外部」（External）。
4. 到「資料存取權」（Data Access），按「新增或移除範圍」（Add or remove scopes），勾選 `https://www.googleapis.com/auth/drive.file`。
5. 到「目標對象」（Audience），按「發布應用程式」（Publish app）。**留在測試狀態的話，每七天就要重新登入一次。**
6. 到「用戶端」（Clients），按「建立用戶端」（Create client），類型選 **電腦版應用程式**（Desktop app）。手機版也用同一組。
7. 複製「用戶端編號」和「用戶端密碼」。

Google 可能會在公開給很多人使用時，要求做基本的應用程式驗證。這個權限屬於不敏感的類型，不需要更嚴格的審查。

## 填進程式

- **自己先用：** 設定 → 進階 → 備份與同步 → 選「只備份」或「同步」，貼上編號和密碼，再按「登入 Google」。
- **讓所有人都能直接登入：** 在專案根目錄放一個 `google.json`，再重新打包：

  ```json
  { "id": "….apps.googleusercontent.com", "secret": "…" }
  ```

  `google.json` 已列在 `.gitignore`，不會跟著原始碼上傳。Google 的文件說明電腦程式的這組密碼不算機密，因為使用者能從程式裡取出；但仍不建議貼到公開的地方。

## 程式會看到什麼

ReadExtra 只要求 `drive.file` 權限，只能存取它自己建立的檔案，看不到雲端硬碟裡的其他東西。檔案都在雲端硬碟的 `ReadExtra` 資料夾：

| 檔名 | 內容 |
| --- | --- |
| `readextra-device-….json` | 同步用，每台裝置只寫自己的一份 |
| `readextra-backup-…-日期.json` | 每日備份，每台裝置保留 14 份 |
| `readextra-cover-….jpg` | 自己換過的書封 |

內容是閱讀進度、書籤、畫線、書庫、最愛、改過的書名與書封，備份另外包含版面和語言設定。不包含書檔、外掛設定、密碼、金鑰。

登入資訊存在裝置上的 `cloud.json`，沒有加密。按「登出」會撤銷授權並刪除。
