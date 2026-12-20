# ORBIT ARCADE · 星环电玩

五款 Three.js 小游戏，一台装在浏览器里的街机。

**在线试玩：<https://richa-yuan.github.io/orbit-arcade/>**

已有 **三款完整可玩的游戏** 通电：3D 三轨跑酷 **《星环疾驰 ORBIT RUSH》**、3D 霓虹弹珠 **《霓虹弹球 NEON PINBALL》** 与 3D 堆叠 **《叠叠高塔 SKY STACK》**；其余两款以手绘 16×16 像素占位符预告，点击卡片可以查看机位说明。无需下载、无需登录、没有外部素材请求。

![ORBIT ARCADE 桌面端大厅](./preview/desktop-hub.jpg)

## 游戏阵容

| 机位 | 游戏 | 类型 | 状态 | 简介 |
| --- | --- | --- | --- | --- |
| 01 | **星环疾驰** ORBIT RUSH | 3D 跑酷 | **现已上线** | 三条轨道、一次跃起，收集星核把连击倍率推到 ×5。 |
| 02 | **霓虹弹球** NEON PINBALL | 3D 弹珠 | **现已上线** | 三颗银球、两块挡板、保险杠、落靶、航道与旋转星门。 |
| 03 | **叠叠高塔** SKY STACK | 3D 堆叠 | **现已上线** | 看准节奏，把滑动的方块码到云上；完美连击可回补宽度。 |
| 04 | 超维穿门 HYPER GATE | 反应挑战 | 像素占位 | 在星门合拢之前穿过去。 |
| 05 | 月面着陆 LUNA LANDER | 物理操控 | 像素占位 | 管好燃料和姿态，在月面上找一个不硌脚的落点。 |

两款占位游戏不会跳转到空页面：点击卡片会打开像素占位说明弹窗，展示对应像素精灵、玩法预告与「先玩星环疾驰」入口。占位素材全部由 `src/pixel-art.js` 里的 16×16 字符网格实时渲染为 SVG，没有位图依赖。

![ORBIT ARCADE 游戏阵容](./preview/desktop-games.jpg)

## 01 · 星环疾驰 ORBIT RUSH

![星环疾驰游戏画面](./preview/desktop-game.jpg)

### 操作

| 动作 | 键盘 | 触屏 |
| --- | --- | --- |
| 向左 / 向右变轨 | `A` / `D` 或 `←` / `→` | 左下 / 右下按钮，或在画面上左右滑动 |
| 跃起 | `Space`、`W` 或 `↑` | 底部中央「跃起」按钮，或在画面上向上滑动 |
| 暂停 / 继续 | `P` 或 `Esc` | 右上角暂停按钮 |
| 静音 | `M` | 右上角声音按钮 |
| 开始 / 重开 | `Enter` / `R` | 界面按钮 |

### 规则

- **三条轨道**：飞船自动向前飞行，速度会随时间与航程从 17 逐渐提升到 37。
- **橙色低路障**可以跃起跳过；**紫色高墙**和**粉色巡逻无人机**必须变轨绕开。
- **星核**（黄绿色菱形）：每颗 +10 分，并累积连击。每 4 颗星核把倍率提升一级，最高 ×5；4 秒内没有接到下一颗星核，连击清零。
- **护盾**：每局 2 层。撞到障碍损失 1 层并获得 1.8 秒无敌；护盾归零后再撞一次，航程结束。
- **青色护盾补给**：捡到可补回 1 层护盾；护盾已满时折算为 +50 分。
- 场景中的障碍排布由程序生成，每一排都至少保留一条可通行路线；所有跳跃排之间留出了完整的起跳与落地时间。
- 最高分保存在浏览器 `localStorage`（`orbit-arcade.orbit-rush.best`），不上传服务器。静音偏好同样保存在本地。
- 支持桌面键盘、移动端触屏按钮与滑动；切到后台时会自动暂停。

### 画面与声音

- **Three.js r187 + WebGL 2**：轨道由自定义 GLSL 着色器绘制流动网格、虚线车道与发光边线；场景包含程序化星云、行星环、卫星、星空、轨道肋梁、灯柱、粒子与泛光后处理。
- **飞船、障碍与星核**全部用 Three.js 几何体与 PBR 材质实时搭建；没有加载外部模型或贴图。
- **Web Audio 合成**：所有音效（拾取、连击升级、跃起、碰撞、护盾、结算）与一段 Am–F–C–G 的 104 BPM 背景循环都由 Web Audio 即时合成，没有音频文件。
- **可访问性**：语义化按钮与标签、键盘焦点管理、`aria-live` 播报、暂停/结算焦点转移、`prefers-reduced-motion` 降级；弹窗使用原生 `<dialog>`。
- **响应式**：桌面、平板、手机竖屏与手机横屏均有独立布局；游戏相机会随宽高比自动调整。

## 02 · 霓虹弹球 NEON PINBALL

![霓虹弹球游戏画面](./preview/desktop-pinball.jpg)

一款带透视视角的 3D 霓虹弹珠台：物理驱动的银球、两块动态挡板、三枚发光保险杠、四枚落靶、`N-E-O-N` 航道、旋转星门、左路弹回装置与三球制流程。整个台面、贴图与音效都在浏览器里实时生成。

### 操作

| 动作 | 键盘 | 触屏 |
| --- | --- | --- |
| 左挡板 | `A` / `←` | 左下「左挡板」按钮（按住） |
| 右挡板 | `D` / `→` | 右下「右挡板」按钮（按住） |
| 蓄力发射 | 按住 `Space`（或 `Enter`），松开点火 | 中间「发射」按钮按住蓄力、松开发射 |
| 轻推 | `N`（每球 3 次） | 左下「轻推」按钮 |
| 暂停 / 继续 | `P` / `Esc` | 右上角暂停按钮 |
| 静音 | `M` | 右上角声音按钮 |
| 返回大厅 | 左上角品牌按钮 / 暂停与结算弹窗里的「返回大厅」 | 同左 |

按住发射约 0.9 秒充满；即使轻点也能把银球送入顶部的超空间轨道。

### 规则与计分

- 每局 **3 颗球**，开局有 8 秒「回收护盾」：护盾有效期内落袋，同一颗球会回到发射器，不扣球数。
- **超空间轨道**：银球沿顶部星环绕行一周 +1,000。
- **三枚保险杠**：每次碰撞 +100，并将银球弹开。
- **弹弓**：左、右各一座，每次弹射 +80。
- **NEON 航道**：依次点亮 `N` `E` `O` `N` 四道航道，各 +150；全部点亮额外 +2,500，并提升倍率。
- **四枚落靶**：各 +500；全部击落后 +5,000、倍率 +1，并给左路弹射重新充能。落靶会在短暂延迟后重新升起。
- **旋转星门**：穿过中央星门 +200，并让旋转叶片加速。
- **左路弹射**：每球一次；银球落入左外道底部的绿色弹射垫时会被弹回场内，+300。
- **倍率**：从 ×1 最高升至 ×5；每颗新球重置为 ×1。达到 5 倍率后，再次完成航道或落靶会获得 +1,500 奖励分。
- 分数与最高分保存在浏览器本地（`orbit-arcade.neon-pinball.best`）。静音偏好与大厅共享（`orbit-arcade.muted`）。

### 技术说明

- **渲染**：Three.js r187，`EffectComposer` + `UnrealBloomPass` 泛光，ACES 色调映射，程序化环境贴图与 Canvas 贴图。
- **物理**：固定 180 Hz 子步长的二维台面物理（X/Z 平面），包括胶囊线段墙壁、圆弧轨道、圆形保险杠/立柱、动态旋转挡板（带入接触面速度）与移动落靶。银球在视觉上使用 3D 球体与滚动旋转、尾迹和粒子。
- **音效**：Web Audio 实时合成（保险杠、挡板、落靶、弹射、轨道、护盾等），无音频文件。
- **嵌入方式**：大厅通过动态创建的 `<iframe>` 加载 `pinball/index.html`；退出时移除 iframe，避免 iframe 历史记录影响浏览器后退。游戏也支持在 `pinball/` 下独立运行（`file://` 亦可）。

## 03 · 叠叠高塔 SKY STACK

![叠叠高塔游戏画面](./preview/desktop-stack.jpg)

一款 3D 堆叠节奏游戏：方块在塔顶上方来回滑动，看准时机落下；悬空的部分会被切掉滚落云端。方块的运动轴在 X 与 Z 之间交替，所以每一层都要同时看准左右与前后。随着塔越搭越高，天空会从金色晚霞慢慢沉入星夜。

### 操作

| 动作 | 键盘 | 触屏 |
| --- | --- | --- |
| 落下方块 | `Space`、`Enter`，或点击画面 | 底部「落下」按钮，或轻触画面 |
| 暂停 / 继续 | `P` / `Esc` | 右上角暂停按钮 |
| 静音 | `M` | 右上角声音按钮 |
| 重新开始 | 暂停 / 结算里的按钮（或 `R`） | 界面按钮 |
| 返回大厅 | 左上角品牌按钮 / 菜单里的「返回大厅」 | 同左 |

### 规则与计分

- **滑动与切割**：方块在塔顶上方来回滑动。落下时与上一层重叠的部分保留，悬空的部分被切掉并翻滚落下；完全错开（没有重叠）则塔歪了，本局结束。
- **交替轴向**：第 1 层沿 X 轴移动，第 2 层沿 Z 轴移动，以此类推；塔顶的宽度与深度会分别被削减。
- **完美落点**：偏移量在容差内（随方块尺寸约 0.10–0.22）会吸附到中心，保留完整宽度。完美得分为 `10 + 15 + 连击加成`，连击加成每级 +5（封顶 +50）。
- **完美回补**：连续 4 次完美落点，会把当前轴的宽度回补 +0.16（不超过初始宽度 4.2）。
- **里程碑**：每叠到 10 层额外 +100 分，并弹出海拔提示。
- **难度**：每层方块往返的半周期从 1.2 秒逐步缩短到 0.5 秒，越往上越考验节奏。
- 最高分保存在浏览器 `localStorage`（`orbit-arcade.sky-stack.best`），静音偏好与大厅共享（`orbit-arcade.muted`）。
- 切到后台或窗口失焦时会自动暂停。

### 画面与声音

- **Three.js r187 + WebGL 2**：圆角方块、带阴影的定向光、柔和的云朵精灵、下沉的太阳、随高度淡入的星空，以及 `EffectComposer` + `UnrealBloomPass` 泛光后处理。
- **天空随高度变化**：由深紫、玫瑰、晚霞橙到星夜的四段渐变插值；太阳随塔升高滑向地平线，星空逐渐点亮。
- **程序化贴图与音效**：云朵、光晕都由 Canvas 实时绘制；落下方块、完美连击、切割、里程碑、结算音效与一段柔和的大七和弦氛围 Pad 全部由 Web Audio 合成。
- **无障碍**：语义化按钮、`aria-live` 得分播报、暂停/结算焦点转移、`prefers-reduced-motion` 降级。
- **嵌入方式**：大厅通过通用 iframe 加载器加载 `stack/index.html`，退出时移除 iframe；也可单独打开 `stack/index.html` 运行（`file://` 亦可）。

### 移动端预览

| 大厅 | 星环疾驰 | 霓虹弹球 | 叠叠高塔 |
| --- | --- | --- | --- |
| ![移动端大厅](./preview/mobile-hub.jpg) | ![移动端星环疾驰](./preview/mobile-game.jpg) | ![移动端霓虹弹球](./preview/mobile-pinball.jpg) | ![移动端叠叠高塔](./preview/mobile-stack.jpg) |

## 本地运行

仓库已经提交构建产物 `dist/app.js`、`dist/style.css`、`dist/fonts/`、`pinball/dist/game.js` 与 `stack/dist/game.js`，所以**不需要构建即可运行**。

```bash
# 最简单：直接双击 index.html

# 或者起一个本地静态服务器（npm run serve）
python3 -m http.server 8790
# 打开 http://127.0.0.1:8790
```

修改源码后重新构建：

```bash
npm install
npm run build
```

`npm run build` 会重新生成：

- `dist/app.js`：esbuild 打包的大厅 +《星环疾驰》Three.js 应用；
- `dist/style.css`：大厅样式（含本地字体资源）；
- `pinball/dist/game.js`：《霓虹弹球》Three.js 游戏包；
- `stack/dist/game.js`：《叠叠高塔》Three.js 游戏包。

## 测试

```bash
npm test             # 三套都跑：大厅 127 项 + 弹珠 47 项 + 高塔 80 项 = 254 项
npm run test:hub     # 只跑大厅 + 星环疾驰 + iframe 集成（scripts/smoke-test.mjs）
npm run test:pinball # 只跑霓虹弹球（scripts/pinball-test.mjs）
npm run test:stack   # 只跑叠叠高塔（scripts/stack-test.mjs）
```

三套测试都会在内存里启动静态服务器，用 Playwright 驱动本机 Chrome（找不到时会尝试常见 Chromium 路径，也可通过 `CHROME_PATH` 指定）。

**`scripts/smoke-test.mjs`（127 项断言）覆盖：**

- 大厅、五张卡片（3 款已上线 + 2 款像素占位）、两款占位弹窗与 Three.js 主视觉；
- 占位弹窗进入游戏、退出按钮、浏览器前进/后退与深链 `#/play/orbit-rush`；
- 通过卡片进入《霓虹弹球》iframe、键盘焦点、Enter 开始、Space 蓄力发射并得分、退出按钮 postMessage 回大厅、iframe 卸载、浏览器后退与深链 `#/play/neon-pinball`；
- 通过卡片进入《叠叠高塔》iframe、加载文案切换、Enter 开始、Space 落下第一块、退出回大厅、iframe 卸载与深链 `#/play/sky-stack`；
- 星环疾驰的变轨、跳跃、低路障免伤、碰撞扣盾、无敌时间、护盾补给、连击倍率与过期、暂停、重开、静音、结算与新纪录；
- 42 秒程序化生成压力运行、最高分 `localStorage` 持久化与刷新恢复；
- 实时游戏循环与键盘响应；
- 390×844 触屏设备上的布局、触屏按钮、滑动、暂停与结算弹窗；
- `file://` 直接打开（无需服务器）时的加载与运行。

**`scripts/pinball-test.mjs`（47 项断言）覆盖：**

- 启动与菜单、蓄力发射、轨道得分、暂停冻结；
- 保险杠、弹弓、星门、轻推、左路弹射；
- 落靶全清与重置、NEON 航道、左右挡板；
- 球权保护、三球落袋与结算、重新开始、静音；
- 触屏发射与挡板、320px 小屏、`file://` 直接打开。

**`scripts/stack-test.mjs`（80 项断言）覆盖：**

- 启动菜单、字体、WebGL 场景与移动端/桌面端布局；
- 完美判定、偏移切割、容差吸附、X/Z 轴交替、宽度回补与计分公式；
- 10 层里程碑、连击、最高分 `localStorage` 持久化与刷新恢复；
- 完全错开后的结算、新纪录徽章、重试、暂停冻结、静音；
- 实时循环、Space / 鼠标点击落下方块、暂停恢复；
- 390px 触屏布局、底部「落下」按钮、轻触画面、暂停与结算弹窗、320×568 小屏；
- `file://` 直接打开。

当前结果：**大厅 127 / 127 + 霓虹弹球 47 / 47 + 叠叠高塔 80 / 80 = 254 / 254 全部通过**。

## 项目结构

```text
orbit-arcade/
├── index.html                 大厅 + 星环疾驰界面 + 通用 iframe 容器 + 占位弹窗
├── assets/
│   ├── fonts/                 本地字体（Orbitron / Rajdhani / Fraunces / Manrope）
│   ├── orbit-rush-cover.webp  星环疾驰封面（由真实游戏画面生成）
│   ├── neon-pinball-cover.webp 霓虹弹球封面（由真实游戏画面生成）
│   └── sky-stack-cover.webp   叠叠高塔封面（由真实游戏画面生成）
├── dist/                      大厅构建产物（提交到仓库，供 GitHub Pages 直接使用）
│   ├── app.js
│   ├── style.css
│   └── fonts/
├── pinball/                   02 号机位：霓虹弹球（独立页面，可单独运行）
│   ├── index.html
│   ├── dist/game.js           弹珠游戏构建产物
│   └── src/
│       ├── game.js            场景、物理、计分、输入、主循环
│       ├── layout.js          台面尺寸与玩法对象坐标
│       ├── textures.js        程序化台面、贴图与贴花
│       ├── audio.js           Web Audio 合成音效
│       └── style.css          弹珠界面与响应式样式
├── stack/                     03 号机位：叠叠高塔（独立页面，可单独运行）
│   ├── index.html
│   ├── dist/game.js           高塔游戏构建产物
│   └── src/
│       ├── game.js            堆叠规则、Three.js 场景、相机、天空与输入
│       ├── audio.js           Web Audio 音效与氛围 Pad
│       └── style.css          高塔界面与响应式样式
├── preview/                   桌面端 / 移动端预览图
├── scripts/
│   ├── build.mjs              esbuild 构建脚本（大厅 + 弹珠 + 高塔）
│   ├── smoke-test.mjs         大厅 / 星环疾驰 / iframe 集成冒烟测试
│   ├── pinball-test.mjs       霓虹弹球端到端冒烟测试
│   └── stack-test.mjs         叠叠高塔端到端冒烟测试
├── src/
│   ├── main.js                应用入口，串联大厅与游戏
│   ├── hub.js                 大厅路由、像素弹窗、Three.js 星环雕塑、iframe 管理
│   ├── game/
│   │   ├── index.js           星环疾驰规则、输入、HUD、状态机与调试接口
│   │   └── world.js           星环疾驰 Three.js 场景、轨道着色器、飞船、障碍、粒子
│   ├── audio.js               Web Audio 音效与背景音乐合成
│   ├── pixel-art.js           两款像素占位精灵与文案
│   └── style.css              大厅与星环疾驰全部样式（响应式、动画、无障碍）
├── .nojekyll                  跳过 Jekyll 处理
├── LICENSE                    MIT
└── package.json
```

## 部署到 GitHub Pages

站点是纯静态文件，构建产物已提交在 `dist/`、`pinball/dist/` 与 `stack/dist/`，页面资源全部为相对路径，因此无需服务端或环境变量。

仓库已配置为 **从 `main` 分支根目录发布**（Settings → Pages → Build and deployment → Deploy from a branch → `main` / `/ (root)`）。`.nojekyll` 会跳过 Jekyll 处理，`dist/`、`pinball/`、`stack/` 与所有静态资源会原样上线；每次 `git push` 到 `main` 后 GitHub Pages 会自动重新构建。

更新站点：

```bash
npm run build                  # 改了 src/、pinball/src/、stack/src/ 或 index.html 后，先更新构建产物
npm test                       # 可选：跑一遍 254 项端到端检查
git add -A && git commit -m "Update game"
git push                       # 推送后 GitHub Pages 自动发布
```

如果以后需要切换为 GitHub Actions 部署，可以在仓库的 Pages 设置中把 Source 改为 **GitHub Actions**，再添加自己的工作流。

调试模式：在 URL 后加 `?debug=1` 可以启用 `window.__ORBIT_DEBUG__`（星环疾驰）、`window.__NEON_DEBUG__`（霓虹弹球）与 `window.__STACK_DEBUG__`（叠叠高塔）测试接口；从大厅带 `debug=1` 进入时也会自动传给嵌入的 iframe。正常游玩不需要。

## 字体与许可

- 代码与像素占位素材：MIT License，见 [LICENSE](./LICENSE)。
- 本地内置字体 Orbitron、Rajdhani、Fraunces、Manrope 来自 Google Fonts，均以 SIL Open Font License 1.1 发布；字体文件仅用于离线渲染与版式，不单独售卖。
- 游戏封面与预览图由本仓库实际运行画面截取生成。

---

**ORBIT ARCADE · 星环电玩** — 下班后的第一站，去星星那边。
