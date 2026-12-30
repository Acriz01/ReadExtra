[繁體中文](README.md) | [简体中文](README.zh-Hans.md) | English

# <img src="docs/assets/icon.png" width="44" height="44" align="top" alt=""> ReadExtra

A free e-book reader for the books on your own device, for Windows, macOS (Apple silicon) and Android. Version 0.8.1.

> [!WARNING]
> **This is an early version.** Its features have only been partly tested, so you may run into problems. Please [report them on GitHub](https://github.com/Acriz01/ReadExtra/issues). You can attach the file from Settings → Advanced → Problem log. It names folders and book files, so look it over first.

**[Web page with pictures and downloads](https://acriz01.github.io/ReadExtra/en.html)**

![The library in ReadExtra](docs/assets/en-glass.webp)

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

To update, press “Check for updates” in “Settings”, then “Download and install”. Version 0.7.1 and earlier do not have this button, so download the new version yourself: replace the old program on Windows and Mac, or install the new APK on Android. Your library, reading positions and settings stay.

### Download from the command line

Windows (in PowerShell):

```powershell
$v = "0.8.1"
curl.exe -L -O "https://github.com/Acriz01/ReadExtra/releases/download/v$v/ReadExtra-$v-win.zip"
tar.exe -xf "ReadExtra-$v-win.zip"
& ".\ReadExtra-$v-win\ReadExtra.exe"
```

macOS (in Terminal):

```sh
v=0.8.1
curl -L -O "https://github.com/Acriz01/ReadExtra/releases/download/v$v/ReadExtra-$v-mac.zip"
unzip -q "ReadExtra-$v-mac.zip"
open "ReadExtra-$v-mac/ReadExtra.app"
```

To run it from the source code you need [Node.js](https://nodejs.org) 22 or later:

```sh
git clone https://github.com/Acriz01/ReadExtra.git
cd ReadExtra
npm install
npm run packs   # the built-in Chinese, English and Japanese translation, optional
npm start
```

Change `0.8.1` to get another version. For Android, use the APK above.

## How to use it

1. Choose the folder with your books. You only do this once. If your books are in several places, such as a tablet and its memory card, press the + beside “By folder” at the side.
2. New books show up by themselves and deleted ones disappear. The desktop app notices changes at once. The phone checks whenever you return to the library, or when you pull the list down.
3. Open a book and read.

To read one file without adding it to the library, press “By folder” at the side and then “Open a file”. On a computer you can also press Ctrl+O or drag the file into the window.

To hide a folder for a while, switch it off in the settings under the book folders. The switches appear once there are two folders. Its books leave the library, the browse lists and the search, and your progress is kept. This is not a password: anyone who opens the settings still sees the name of the folder.

ReadExtra normally only reads your book files. It never changes or deletes them. There are two exceptions, and you have to turn on both yourself: [deleting files](#deleting-files), and downloading books with the NAS or Calibre plugin (they go into a folder named `ReadExtra` inside your book folder).

If you forget how something works, press the question mark at the bottom of the side list (or F1 on a computer) and type what you are looking for.

Formats: EPUB, PDF, Word (DOCX, DOC), TXT, MOBI, AZW3, AZW, PRC, FB2, CBZ. Copy-protected (DRM) books and Word files with a password cannot be opened.

Word files are laid out anew to fit the screen, not page by page as on paper. The old DOC format shows text, tables and notes but no pictures; to see those, save the file as DOCX in Word first.

Interface languages: Traditional Chinese, Simplified Chinese, English, Japanese, Korean, German, French, Spanish.

### Search

Type any part of a title, author or file name. Traditional and Simplified Chinese find each other. If nothing matches, letters with gaps between them are accepted too.

Use the funnel at the right of the search field (Filters) to combine a folder, including subfolders, with a format. Keywords are optional. Use × to remove one filter or Clear filters to keep the keywords and remove both.

### Reading progress

Every book you have opened shows a clear bar and a percentage on its cover. “Reading now” at the side lists them all.

### Styles

“Style” at the side, under “Browse”, offers thirty-eight looks, each in light and dark:

- **Basic:** Default, Plain, Custom background
- **Computers and screens:** Mac style, Win7 style, Classic Mac OS, Code editor IDE, Terminal, Dot matrix
- **Nature and space:** Rainforest, Sunny beach, Coral reef, Deep sea, Space, Aurora
- **Study and stationery:** Wooden bookcase, Grand Library, Gilt leather, Kraft paper, Card catalogue, Squared paper, Newspaper, White and black board, Blueprint
- **East Asian tradition:** Ink wash, Celadon, Indigo dye, Seigaiha, Cherry blossom
- **Art and design:** Art Deco, Pop art, Terrazzo, Filmstrip
- **Sci-fi and machines:** Cyberpunk, PCB, Steampunk
- **Seasonal:** Christmas, Year of the Sheep

The globe at the bottom of the side list changes the language.

To see more books at once, put the side list away with the icon beside the name at the top left. The icon in the same corner brings it back.

### Turning pages

- **Computer:** press the arrows beside the page, or use the arrow keys, the space bar or the mouse wheel. You can also hold the mouse on an empty spot and drag sideways, or flick quickly over the text.
- **Phone:** tap the left or right side of the screen, or swipe.

Books with lines that run downwards are read from the right: swipe to the right, or press the arrow on the left, for the next page. Picture pages in such a book turn the same way. If you prefer lines that run across, [change it under Layout](#layout).

To turn pages with another key, add it under Layout → Keys for turning.

### Layout

Press “Layout” while reading:

- **Text:** size, colour, line spacing, typeface, margins, Chinese script
- **Direction of lines:** downwards as in the book, or across. Only shown for books with lines that run downwards, and used for all of them
- **Background:** five ready colours, or one of your own
- **Pages:** one or two, and a page-turning effect (off by default)
- **Turning:** page by page, scroll down, or scroll sideways

### Comics

Opens CBZ files, and EPUBs and PDFs with one picture on each page. To read them as one long strip, choose Layout → Turning → Scroll down. For Japanese comics set the reading direction to right to left. Other volumes in the same folder follow it.

### Colours of PDFs

With a dark or coloured background, pages with text change along with it, while comics, photos and scans keep their colours. Under Layout → PDF page colours you can keep every page as it is, or let all of them follow the background.

### Pictures

Press a picture in a book to enlarge it. On a computer, zoom with the wheel and drag to move. On a phone, use two fingers, and press and hold for pictures at the edge of the page.

### Your own shelves

Press “New shelf” in the side menu to sort books into science fiction, textbooks, papers and so on. A book can be on several shelves, and each shelf can have a colour.

- **Many books at once:** open the shelf, press “Choose books”, tick them and press “Done”.
- **From the list:** press “Select” at the top, choose books, then “Add to shelf”. On a computer, Shift takes all books in between, and you can drag books onto a shelf at the side.

### Changing title, author and cover

Press ⋮ next to a book and choose “Edit title and cover”. The changes are kept inside ReadExtra. The file is not touched, and you can go back at any time.

### Deleting files

To tidy up your folders with ReadExtra, turn on “Allow deleting book files” under Settings → Advanced. It is off by default and warns you first. Once it is on, the menu of a book and the bar for several books offer “Delete file”. This really deletes the file in your folder, and it asks every time.

- **Windows and macOS:** files go to the Recycle Bin or Trash, where you can get them back. Places without one, such as some USB and network drives, are asked about separately.
- **Android:** files are deleted at once and cannot be brought back.

### Translation

Press “Translate” while reading and choose “Both languages” or “Translation only”. For PDFs the translation appears beside the page. You can also select some text and press “Translate”.

- Chinese and English, and Japanese into either, are built in and work at once. Other languages need a translation pack the first time (the list shows its size). After that no internet is needed. Nothing from the book is sent anywhere.
- Finished translations are saved on the device, so a book opens with the same words every time. “Translate the whole book now” does everything in one go. “Translate again” clears the saved translation of that book.
- The packs are the ones Firefox uses. They are good for following a text; tone and wordplay in novels often suffer. For better results install the `ai-translate` plugin, which uses a language model on your own computer or an online service.
- Packs are managed under Settings → Advanced → Translation packs. If the download does not work, download a pack (for example `en-to-zh-Hant.zip`) from the [Releases page](https://github.com/Acriz01/ReadExtra/releases) and install it.

### Backup and sync

> [!CAUTION]
> **This is an early version. Backup and sync has not been tested yet, so it is better not to use it for now.**

This keeps a second copy of your **reading records**, so they survive a new computer or a reinstall, and so you can read on several devices in turn. It is off by default, under Settings → Advanced → Backup and sync.

- **Kept:** your place in each book, bookmarks, highlights, shelves, favourites, and the titles, authors and covers you changed.
- **Not kept:** the book files. To read a book on another device, copy the file there yourself. If it is the same file, your records join up with it, even under another name.
- No book is ever deleted by this.

**Step 1: choose a mode**

| | Backup only | Sync |
| --- | --- | --- |
| Good for | One device, in case it breaks or is reinstalled | Reading on two or more devices in turn |
| What it does | Saves one copy on each day you open ReadExtra and keeps the last 14 | Brings the records of all devices together, so each one goes on from where you last stopped |
| What you do | Press “Restore” when needed and choose the day to go back to | Turn it on on every device, then leave it alone |

**Step 2: choose where to keep it**

| | A folder on this computer | Google Drive |
| --- | --- | --- |
| Works on | Computers only | Computers and phones |
| Sign-in | None | Your Google account |
| Before you start | Choose a folder that Google Drive, OneDrive or a similar program keeps in sync | For now you must first create a client ID, see [docs/GOOGLE-DRIVE.md](docs/GOOGLE-DRIVE.md) (in Chinese) |

For sync, every device must use the same kind of place. One device on a folder and another on Google Drive will not find each other. If you use a folder, choose the same cloud folder on every computer, and let the cloud program finish before you change to another one.

After that it runs by itself. Press “Run now” to save at once.

**Getting your records back on a new computer**

1. Install ReadExtra there and put your books into the book folder.
2. Open “Backup and sync” and choose the same mode and place as before.
3. With “Sync”, the records come back by themselves. With “Backup only”, press “Restore” and choose the newest copy marked “Another device”.

If you restored the wrong copy, press “Undo” right away.

### Keyboard

| Key | Action |
| --- | --- |
| Arrow keys, Space, PageUp, PageDown, mouse wheel | Turn pages, or move while scrolling |
| F1 | Open the help |
| Ctrl + F | Search the library, or inside a book |
| Ctrl + plus, minus | Text size; zoom in PDFs and scrolled comics |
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

## License

Copyright (C) 2026 Acriz Lu

ReadExtra is released under the [GNU General Public License, version 3 (GPL-3.0)](LICENSE). You may use, change and share it freely. If you share a changed version, its source code must be available under the same terms. There is no warranty.

The open-source components it uses have licenses of their own, listed in [THIRD-PARTY.txt](THIRD-PARTY.txt).
