[繁體中文](README.md) | 简体中文 | [English](README.en.md)

# ReadExtra

免费的本地电子书阅读器，支持 Windows、macOS（M 系列芯片）和 Android。目前版本 0.3.3。

> [!WARNING]
> **这是早期版本**，功能只经过部分测试，使用时可能会遇到问题。遇到问题请到 [GitHub 反馈](https://github.com/Acriz01/ReadExtra/issues)。

**[介绍与下载网页](https://acriz01.github.io/ReadExtra/zh-Hans.html)**

![ReadExtra 的书库](docs/assets/zh-Hans-glass.webp)

## 下载与安装

文件都在 [Releases 页面](https://github.com/Acriz01/ReadExtra/releases)，选最新的版本。

| 设备 | 文件 | 安装方式 |
| --- | --- | --- |
| Windows 10 以上（64 位） | `ReadExtra-版本-win.zip` | 整个解压，打开 `ReadExtra.exe` |
| macOS 13 以上（M 系列芯片） | `ReadExtra-版本-mac.zip` | 在 Mac 上解压，打开 ReadExtra |
| Android 8 以上 | `ReadExtra-版本-android.apk` | 在手机上打开文件，允许此来源安装应用 |

第一次打开时，系统可能会警告不认识这个开发者，因为 ReadExtra 没有购买微软和苹果的开发者证书：

- **Windows：** 点“更多信息”，再点“仍要运行”。
- **Mac：** 打开“系统设置 → 隐私与安全性”，向下滚动，点“仍要打开”。

更新时，Windows 和 Mac 用新版替换旧的程序，Android 直接安装新的 APK。书库、阅读进度和设置都会保留。

### 用命令下载

Windows（在 PowerShell 执行）：

```powershell
$v = "0.3.3"
curl.exe -L -O "https://github.com/Acriz01/ReadExtra/releases/download/v$v/ReadExtra-$v-win.zip"
tar.exe -xf "ReadExtra-$v-win.zip"
& ".\ReadExtra-$v-win\ReadExtra.exe"
```

macOS（在终端执行）：

```sh
v=0.3.3
curl -L -O "https://github.com/Acriz01/ReadExtra/releases/download/v$v/ReadExtra-$v-mac.zip"
unzip -q "ReadExtra-$v-mac.zip"
open "ReadExtra-$v-mac/ReadExtra.app"
```

下载源代码并运行，需要 [Node.js](https://nodejs.org) 22 以上：

```sh
git clone https://github.com/Acriz01/ReadExtra.git
cd ReadExtra
npm install
npm start
```

把 `0.3.3` 换成想要的版本号，就能下载其他版本。Android 请直接用上面的 APK。

## 使用方式

1. 打开后选择放书的文件夹，只需要选一次。
2. 之后放进去的书会自动出现，删掉的书会自动消失。电脑版会自动检测；手机回到书库时会自动检查，也可以把清单往下拉来更新。
3. 点书就能阅读。

ReadExtra 平常只读取书籍文件，不会修改或删除。只有两个例外，都要你自己打开：[删除书籍文件](#删除书籍文件)，以及从 NAS 或 Calibre 插件下载书（文件会存进书籍文件夹里的 `ReadExtra` 文件夹）。

忘记怎么操作时，按侧边下方的问号（电脑也可以按 F1），打字就能查询每一项功能。

支持格式：EPUB、PDF、TXT、MOBI、AZW3、AZW、PRC、FB2、CBZ。有版权保护（DRM）的书无法打开。

界面语言：繁体中文、简体中文、英文、日文、韩文、德文、法文、西班牙文。

### 搜索

输入书名、作者或文件名的任何一部分就能找到，繁体和简体通用，例如“银河”会找到《銀河漂流指南》。完全没有结果时，也接受跳着打的字，例如“银漂指”。

### 阅读进度

翻开过的书，封面下方会有半透明的进度条和百分比。侧边的“正在阅读”会列出所有翻开过的书。

### 界面风格

位置：设置 → 界面风格。有液态玻璃、Mac 风格、Win7 风格、简洁、木书柜、牛皮纸、水墨和点阵屏幕八种，每种都有浅色和深色。界面语言可以按侧边下方的地球图标更换。

### 看图片

点书里的图片可以放大。电脑用滚轮缩放、按住拖动；手机用两指缩放，图片在页面边缘时可以长按打开。

### 自定义书库

在侧边菜单按“新建书库”，创建科幻、教科书、论文等分类。一本书可以放进多个书库。要一次加入多本时，电脑按住 Ctrl（Mac 是 ⌘）点击，手机长按书本。电脑也可以直接把书拖到书库上。

### 编辑书名、作者、封面

按书本旁的“⋮”，选“编辑书名与封面”。修改只存在 ReadExtra 里，不会改动文件，随时可以还原。

### 删除书籍文件

想用 ReadExtra 整理文件夹时，到“设置 → 高级”打开“允许删除书籍文件”。默认关闭，打开时会先警告。打开之后，书的菜单和多选工具栏会多出“删除书籍文件”，会真的删掉文件夹里的文件，每次都会再确认一次。

- **Windows 和 macOS：** 文件会先移到回收站或废纸篓，可以找回。没有回收站的位置（例如部分 U 盘和网络硬盘）会另外询问。
- **Android：** 直接删除，无法恢复。

### 翻译

阅读时按“翻译”，选“双语对照”或“只看译文”。PDF 的译文会显示在页面旁边。也可以选取一段文字，再按“翻译”。

- 第一次使用某个语言时要下载翻译模块（英文翻成繁体中文约 34 MB），之后不需要网络，书的内容也不会传出去。
- 翻过的内容会存在这台设备上，下次打开直接显示，不会重新翻译，也不会变。“先翻好整本书”可以一次翻完。“重新翻译”会清掉这本书的译文再翻一次。
- 模块来自 Firefox 的翻译功能，适合看懂大意；小说的语气和双关语常常翻不好。想要更好的质量，可以安装 `ai-translate` 插件，使用自己电脑上的语言模型或在线服务。
- 模块的下载和移除在“设置 → 高级 → 本地翻译模块”。无法下载时，可以从 [Releases 页面](https://github.com/Acriz01/ReadExtra/releases)下载模块文件（例如 `en-to-zh-Hant.zip`）再安装。

### 备份与同步

> [!CAUTION]
> **这是早期版本，备份与同步尚未经过测试，建议先不要使用。**

这个功能把你的**阅读记录**另外存一份。换电脑、重装系统，或在好几台设备上轮流读时，记录就不会丢。默认关闭，位置在设置 → 高级 → 备份与同步。

- **会保存：** 阅读进度、书签、划线、自定义书库、最爱，以及你改过的书名、作者和封面。
- **不会保存：** 书籍文件本身。要在另一台设备上读同一本书，请自己把文件放过去。只要是同一个文件，就算文件名不同，记录也会自动接上。
- 这个功能不会删除任何书。

**第一步：选模式**

| | 只备份 | 同步 |
| --- | --- | --- |
| 适合谁 | 只用一台设备，怕电脑坏掉或要重装 | 在两台以上的设备轮流读 |
| 会做什么 | 有打开 ReadExtra 的日子各存一份，保留最近 14 份 | 把每台设备的记录合在一起，换一台就从最后读到的地方接着读 |
| 你要做什么 | 需要时按“还原”，选要回到哪一天 | 每台设备都要打开，之后不用管它 |

**第二步：选存放位置**

| | 电脑上的文件夹 | Google 云端硬盘 |
| --- | --- | --- |
| 哪些设备能用 | 只有电脑 | 电脑和手机 |
| 要登录吗 | 不用 | 要登录 Google |
| 事前准备 | 选一个由 Google 云端硬盘、OneDrive 等程序自动同步的文件夹 | 目前要先申请一组客户端 ID，做法在 [docs/GOOGLE-DRIVE.md](docs/GOOGLE-DRIVE.md) |

使用同步时，所有设备都要选同一种存放位置，不能一台选文件夹、另一台选 Google 云端硬盘。选文件夹的话，每台电脑要选同一个云端文件夹；换到另一台之前，先等云端程序传完。

设置好之后会自动执行，想马上存一次可以按“立即执行”。

**换了新电脑，怎么拿回记录？**

1. 在新电脑安装 ReadExtra，把书放进书籍文件夹。
2. 打开“备份与同步”，选和以前一样的模式和存放位置。
3. 以前用“同步”的话，记录会自动回来。以前用“只备份”的话，按“还原”，选标着“另一台设备”的最新一份。

还原错了，可以马上按“撤销”。

### 电脑快捷键

| 按键 | 功能 |
| --- | --- |
| ← →、空格键、PageUp、PageDown、鼠标滚轮 | 翻页 |
| F1 | 打开说明 |
| Ctrl + F | 搜索（在书库找书，在书里找文字） |
| Ctrl + 加号、减号 | 放大、缩小文字；PDF 为缩放页面 |
| F11 | 全屏 |
| F5 | 刷新书库 |
| Esc | 关闭面板、离开全屏 |

### 朗读

电脑使用系统内置的声音，手机使用系统的“文字转语音”。手机关闭屏幕后会继续朗读，可以用通知、锁屏或耳机按键控制。听到不喜欢的声音时，按朗读栏的“声音”更换。开着“只看译文”时会朗读译文，其他时候朗读原文。

### 插件

位置：设置 → 高级 → 插件。示例插件可以从 [Releases 页面](https://github.com/Acriz01/ReadExtra/releases)下载：

| 文件 | 功能 |
| --- | --- |
| `ai-translate.zip` | 用语言模型翻译，包括自己电脑上的 LM Studio 和 Ollama |
| `deepl-translate.zip` | 用 DeepL 翻译，需要自己的密钥 |
| `libretranslate.zip` | 连接自己架设的 LibreTranslate |
| `webdav-library.zip` | 浏览并下载 NAS 里的书（WebDAV） |
| `opds-catalog.zip` | 连接 Calibre 内容服务器或其他 OPDS 书库 |
| `openai-voice.zip` | 使用自己的语音服务朗读 |
| `language-template.json` | 语言包模板，翻译后即可安装 |

自己写插件请看 [docs/PLUGINS.md](docs/PLUGINS.md)。

## 开发

项目结构、测试与打包方式请看 [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)。
