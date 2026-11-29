# 越读 · Việt Đọc

> 用一篇故事，读懂越南语。  
> 一个移动优先、零后端、可离线使用的越南语分级阅读 App。

> **在线地址**：<https://chenjihao0101-pixel.github.io/viet-reader/>  
> **GitHub 仓库**：<https://github.com/chenjihao0101-pixel/viet-reader>

![扫码打开越读](docs/live-qr.png)

> **第一次使用 / 想装到手机 / 想更新文章**：直接看 [使用指南.md](使用指南.md)，那是一份不夹技术术语的步骤说明。本文档主要给开发者看。

参考 [Langi](https://langi.app/learn-vietnamese) 的「分级故事 + 逐句音频 + 点词查询 + 生词复习」体验，并针对中文母语者补上**短语翻译、名词翻译、整篇翻译**。阅读器同时提供「逐句学习」与「整篇阅读」两种形态。

![图书馆](docs/library-mobile.png)

![学习模式](docs/reader-mobile.png)

![阅读模式](docs/reading-mobile.png)

| 点词卡 | 短语卡 | 复习 |
| --- | --- | --- |
| ![点词](docs/word-card.png) | ![短语](docs/phrase-card.png) | ![复习](docs/review.png) |

---

## 快速开始

### 方式一：直接打开（最简单）

双击 `index.html` 即可。所有文章、词典和 MP3 都在本地，断网也能读、能听。

> 直接用 `file://` 打开时，PWA 安装和 Service Worker 不生效，但阅读、发音、生词本、复习全部可用。

### 方式二：本地服务器（可安装 PWA / 手机访问）

```powershell
# 在本目录打开 PowerShell
powershell -ExecutionPolicy Bypass -File .\serve.ps1
# 然后访问 http://localhost:8080/
```

或者：

```bash
python -m http.server 8080
```

在 Chrome / Edge 地址栏右侧选择「安装 越读」，即可像 App 一样从桌面启动；Service Worker 会缓存界面和听过的音频。

---

## 已实现的功能

### 两种阅读形态

| | 学习模式 | 阅读模式 |
| --- | --- | --- |
| 排版 | 一句一行，左侧句子播放键 | 按段落连续排版，像一篇文章 |
| 中文 | 可逐句显示 / 隐藏 | 不打断正文，整篇译文从工具栏打开 |
| 音频 | 逐句播放，句子高亮、自动滚动 | 每篇一个完整 MP3，一次播放到底；当前句高亮并自动滚动 |
| 适合 | 精读、跟读、查词 | 通读、泛读、通勤时听 |
| 点词/短语 | 支持 | 支持，词卡里还会显示「所在短语」 |

切换在阅读器工具栏最左侧的「学习 / 阅读」；两种模式共用同一份文章、词典、生词本和完成状态。

### 分级阅读

- 26 篇原创短文：A1 / A2 各 8 篇，B1 / B2 各 5 篇；新增 A1/A2 每篇约 100–135 个越南语音节（10–12 句、22–31 个短语）。
- 主题覆盖日常生活、家庭、旅行、城市、职场、节日、咖啡文化、气候变化。
- 图书馆支持等级筛选、标题/主题搜索、阅读进度和「继续学习」。

### 三种粒度的翻译

| 粒度 | 交互 |
| --- | --- |
| 单词 | 阅读器默认「单词」模式，点任意词弹出词卡：词性、中文释义、所在句、发音、收藏 |
| 短语 | 切到「短语」模式，按意群高亮；点整块弹出短语卡：整段发音、中文、逐词拆解 |
| 整篇 | 工具栏「整篇翻译」→ 全文中文；可切「中越对照」，对照页每句都能播 |

「本课重点」还单独列出本篇的**名词**和**短语**，每个都能发音、收藏。

### 音频

- 每句、每个词、每个短语都有预生成的越南语 MP3。
- 每篇文章另有一个完整 MP3：阅读模式只加载这一个文件，一次播放全文；音频按逐句时间轴推进，当前句高亮并自动滚动，播放条显示「第 X / 10 句」。
- 点单词或短语卡会自动发音一次（可在「我的 → 点词自动发音」关闭），也可以点喇叭反复听。
- 单句播放 / 循环听 / 全文连播：逐句高亮、自动滚动、句间停顿 430ms。
- 0.75× / 0.9× / 1× / 1.15× / 1.3× 变速（Web Audio 保持音高）。
- 底部播放条：上一句、暂停/继续、下一句、速度、关闭。
- 音频缺失时自动回退浏览器 `speechSynthesis`，并给出提示。

### 学习闭环

- 生词/短语收藏，记录来源文章与原句。
- 简化 Leitner 间隔复习：10 分钟 → 1 天 → 2 天 → 4 天 → 7 天 → 15 天。
- 复习卡先回忆再翻面，三档评分（忘了 / 模糊 / 记得）。
- 阅读进度、连续学习天数、累计阅读分钟。
- 数据存 `localStorage`，支持导出 JSON、一键清空。

### 体验细节

- 移动端 390px 无横向滚动；桌面端双列书库 + 居中阅读栏。
- 浅色 / 深色 / 跟随系统。
- 正文字号 85%–135% 可调。
- 键盘可操作：词/短语可 Tab 聚焦，Esc 关闭弹层，阅读器空格暂停/继续。
- 不需要登录，不上传任何数据。

---

## 目录结构

```
viet-reader/
├── index.html               # 应用壳
├── css/styles.css           # 设计系统与响应式样式
├── js/app.js                # 路由、阅读器、查词、播放器、复习
├── data/content.js          # 由 content/*.json 生成（文章 + 词典 + 预切词）
├── audio/
│   ├── manifest.js          # 文章 / 句子 / 词 / 短语 → MP3 映射
│   ├── articles/<id>.mp3    # 每篇一个完整音频（阅读模式）
│   ├── sentences/<id>/      # 每句音频（学习模式）
│   └── terms/               # 词与短语音频
├── content/
│   ├── articles.json        # 文章源文件
│   └── lexicon.json         # 越南语词典（词性 + 中文 + 分词用）
├── tools/
│   ├── vn_tokenizer.py      # 词典最长匹配分词（与前端预计算一致）
│   ├── check_content.py     # 词典覆盖率 / 短语对齐检查
│   ├── build_data.py        # JSON → data/content.js
│   ├── generate_audio.py    # edge-tts 批量生成句子 / 词 / 短语音频
│   ├── build_article_timeline.py # 拼接整篇 MP3 + 逐句时间轴
│   ├── repair_audio.py      # 低并发补生成缺失 / 截断的音频
│   └── verify_audio.py      # 检查音频与时间轴
├── assets/icon.svg
├── manifest.webmanifest
├── sw.js
├── serve.ps1
├── update-article.ps1        # 改一篇文章后：检查→构建→重生成音频→校验
├── PLAN.md                   # 产品与技术方案
├── 使用指南.md               # 给非开发者的：安装到手机 / 更新文章
└── README.md
```

---

## 内容维护

### 加一篇文章

1. 编辑 `content/articles.json`，追加：

```jsonc
{
  "id": "a2-my-article",
  "level": "A2",
  "topic": "旅行",
  "title": "Tiêu đề tiếng Việt",
  "titleZh": "中文标题",
  "summary": "一句中文摘要",
  "minutes": 5,
  "cover": { "emoji": "🌊", "from": "#8FB7A2", "to": "#2F6B57" },
  "sentences": [
    {
      "vi": "Câu tiếng Việt.",
      "zh": "中文翻译。",
      "phrases": [{ "vi": "cụm từ", "zh": "短语翻译" }]
    }
  ],
  "nouns": [{ "vi": "danh từ", "zh": "名词翻译" }]
}
```

2. 在 `content/lexicon.json` 补齐所有生词（键为小写，词性 + 中文）。
3. 运行检查，直到 `missing terms: 0` 且没有短语对齐错误：

```powershell
python tools/check_content.py
```

4. 重新生成前端数据：

```powershell
python tools/build_data.py
```

5. 生成新增音频（已存在的文件会自动跳过；会同时生成整篇 MP3）：

```powershell
pip install -r tools/requirements.txt
python tools/generate_audio.py --concurrency 3
python tools/repair_audio.py --concurrency 2
python tools/verify_audio.py
```

### 词典与分词

越南语书写以音节为单位，`thành phố`、`cà phê` 是一个词。项目采用**词典最长匹配**（最多 5 音节），在构建时把每句预切成 token，运行时不再分词，保证前端与音频生成对同一个词。

`data/content.js` 中每个 token 已包含：

```json
{ "text": "Sài Gòn", "term": "sài gòn", "prefix": "", "suffix": "" }
```

`phrases` 保存了短语在 token 数组中的 `start/end` 区间，前端据此渲染短语色块。

### 音频音色

默认使用在线越南语音色生成。当前交付的 26 篇音频为 Google 越南语女声；`tools/generate_audio.py` 也支持 Edge 的 `vi-VN-NamMinhNeural` 男声 / `vi-VN-HoaiMyNeural` 女声：

```powershell
# 用 Edge 男声重新生成某一篇（示例）
python tools/generate_audio.py --article a2-dalat-day --voice vi-VN-NamMinhNeural --force
```

> 在线语音都是标准越南语，不区分南北口音。若要 Langi 式的南部西贡口音，可替换为 Vbee 音色或真人录音，前端只需重新生成 `audio/manifest.js`。

---

## 数据与隐私

所有学习数据保存在浏览器 `localStorage`：

- `viendoc.settings.v1`：设置
- `viendoc.progress.v1`：阅读进度
- `viendoc.words.v1`：生词本
- `viendoc.stats.v1`：连续天数

没有账号、没有网络请求、没有埋点。换设备前可在「我的 → 导出学习数据」备份 JSON。

---

## 已知限制

- 在线语音是标准越南语，不是专门的南部口音；音频为预生成，改文案后需重跑生成脚本。
- 音频来自在线 TTS（当前为 Google 越南语女声），仅供学习与产品演示；如需商用，请替换为有明确授权的 TTS 或真人录音。
- 分词依赖人工词典；新增文章若有词典未覆盖的词，会被拆成单音节并显示「暂无释义」。`check_content.py` 会拦住这种情况。
- 目前是 Web/PWA，不是原生安装包；可用 Capacitor/Tauri 直接封装。
- 没有账号与云同步；清理浏览器数据会丢失进度（可先导出）。
- PWA 模式下，音频在第一次播放后才会被 Service Worker 缓存；`file://` 直接打开时全部音频本来就在本地。

---

## 技术栈

原生 HTML / CSS / JavaScript，无框架、无构建、无后端。音频由 [edge-tts](https://github.com/rany2/edge-tts) 预生成。文章为原创学习材料。
