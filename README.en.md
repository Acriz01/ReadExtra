[繁體中文](README.md) | [简体中文](README.zh-Hans.md) | English

# ReadExtra

An e-book reader for the books on your own device, for Windows, macOS (Apple silicon) and Android. Version 0.2.1, not public yet.

## Download and install

Everything is on the [Releases page](https://github.com/Acriz01/ReadExtra/releases). Take the newest version.

| Device | File | How to install |
| --- | --- | --- |
| Windows 10 or later (64-bit) | `ReadExtra-version-win.zip` | Unzip the whole folder and open `ReadExtra.exe` |
| macOS 13 or later (Apple silicon) | `ReadExtra-version-mac.zip` | Unzip it on the Mac and open ReadExtra |
| Android 8 or later | `ReadExtra-version-android.apk` | Open the file on the phone and allow this source to install apps |

The first time, the system may warn that it does not know the developer, because ReadExtra has no paid certificate from Microsoft or Apple:

- **Windows:** press “More info”, then “Run anyway”.
- **Mac:** open System Settings → Privacy & Security, scroll down and press “Open Anyway”.

To update, replace the old program on Windows and Mac, or install the new APK on Android. Your library, reading positions and settings stay.

## How to use it

1. Choose the folder with your books. You only do this once.
2. New books show up by themselves and deleted ones disappear. The desktop app notices changes at once. The phone checks whenever you return to the library, or when you pull the list down.
3. Open a book and read.

ReadExtra only reads your book files and has no way to delete them. The one time it writes to a book folder is when you download a book with the NAS or Calibre plugin. Those files go into a folder named `ReadExtra` inside your book folder.

Formats: EPUB, PDF, TXT, MOBI, AZW3, AZW, PRC, FB2, CBZ. Copy-protected (DRM) books cannot be opened.

Interface languages: Traditional Chinese, Simplified Chinese, English, Japanese, Korean, German, French, Spanish.

### Search

Type any part of a title, author or file name. Traditional and Simplified Chinese find each other. If nothing matches, letters with gaps between them are accepted too.

### Pictures

Press a picture in a book to enlarge it. On a computer, zoom with the wheel and drag to move. On a phone, use two fingers, and press and hold for pictures at the edge of the page.

### Your own shelves

Press “New shelf” in the side menu to sort books into science fiction, textbooks, papers and so on. A book can be on several shelves. To add many at once, hold Ctrl (⌘ on a Mac) and click, or press and hold on a phone. On a computer you can also drag books onto a shelf.

### Changing title, author and cover

Press ⋮ next to a book and choose “Edit title and cover”. The changes are kept inside ReadExtra. The file is not touched, and you can go back at any time.

### Translation

Press “Translate” while reading and choose “Both languages” or “Translation only”. For PDFs the translation appears beside the page. You can also select some text and press “Translate”.

- Each language needs a translation pack the first time (English to Traditional Chinese is about 34 MB). After that it works without internet, and nothing from the book is sent anywhere.
- Finished translations are saved on the device, so a book opens with the same words every time. “Translate the whole book now” does everything in one go. “Translate again” clears the saved translation of that book.
- The packs are the ones Firefox uses. They are good for following a text; tone and wordplay in novels often suffer. For better results install the `ai-translate` plugin, which uses a language model on your own computer or an online service.
- Packs are managed under Settings → Advanced → Translation packs. If the download does not work, download a pack (for example `en-to-zh-Hant.zip`) from the [Releases page](https://github.com/Acriz01/ReadExtra/releases) and install it.

### Backup and sync

Settings → Advanced → Backup and sync. Off by default. It keeps your place, bookmarks, highlights, shelves, favourites, and changed titles and covers. Book files are never uploaded and no book is ever deleted.

- **Backup only:** one copy a day, the last 14 are kept.
- **Sync:** turn it on on each device to go on reading anywhere. The same file is recognised even under another name.
- **Where:** sign in to Google Drive, or on a computer choose a folder that Google Drive, OneDrive or a similar program keeps in sync, without signing in.

Signing in to Google needs a client ID for ReadExtra first. See [docs/GOOGLE-DRIVE.md](docs/GOOGLE-DRIVE.md) (in Chinese).

### Keyboard

| Key | Action |
| --- | --- |
| ← →, Space, PageUp, PageDown, mouse wheel | Turn pages |
| Ctrl + F | Search the library, or inside a book |
| Ctrl + plus, minus | Text size; zoom in PDFs |
| F11 | Full screen |
| F5 | Refresh the library |
| Esc | Close a panel, leave full screen |

### Reading aloud

Computers use the voices of the system, phones the system's text-to-speech. The phone goes on reading with the screen off and can be controlled from the notification, the lock screen or a headset. Press “Voice” to change the voice. With “Translation only” the translation is read, otherwise the original.

### Plugins

Settings → Advanced → Plugins. Samples are on the [Releases page](https://github.com/Acriz01/ReadExtra/releases):

| File | What it does |
| --- | --- |
| `ai-translate.zip` | Translate with a language model, including LM Studio and Ollama on your own computer |
| `deepl-translate.zip` | Translate with DeepL, using your own key |
| `libretranslate.zip` | Use your own LibreTranslate server |
| `webdav-library.zip` | Browse and download books from a NAS (WebDAV) |
| `opds-catalog.zip` | Connect to a Calibre content server or another OPDS catalogue |
| `openai-voice.zip` | Read aloud with your own voice service |
| `language-template.json` | Template for another interface language |

To write your own, see [docs/PLUGINS.md](docs/PLUGINS.md) (in Chinese).

## Development

Structure, tests and packaging: [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) (in Chinese).
