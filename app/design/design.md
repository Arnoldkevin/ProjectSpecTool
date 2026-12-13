---
name: ProjectSpec Workbench
version: RC23
colors:
  background: '#F6F6F7'
  surface: '#FFFFFF'
  surface-raised: '#FBFBFC'
  surface-sunken: '#EFEFF1'
  on-surface: '#141416'
  on-surface-variant: '#55585E'
  muted: '#676A70'
  outline: '#E5E6E8'
  outline-strong: '#D6D8DC'
  primary: '#0F766E'
  on-primary: '#FFFFFF'
  primary-hover: '#0B5C56'
  pill-active: '#1B1C1F'
  on-pill-active: '#FFFFFF'
typography:
  display:
    fontFamily: Geist
    fontSize: 28px
    fontWeight: '600'
    lineHeight: 36px
    letterSpacing: -0.02em
  headline:
    fontFamily: Geist
    fontSize: 20px
    fontWeight: '600'
    lineHeight: 28px
    letterSpacing: -0.01em
  title:
    fontFamily: Geist
    fontSize: 16px
    fontWeight: '600'
    lineHeight: 24px
  body:
    fontFamily: Geist
    fontSize: 14px
    fontWeight: '400'
    lineHeight: 22px
  body-sm:
    fontFamily: Geist
    fontSize: 13px
    fontWeight: '400'
    lineHeight: 20px
  label:
    fontFamily: Geist
    fontSize: 12px
    fontWeight: '500'
    lineHeight: 16px
  micro:
    fontFamily: Geist
    fontSize: 11px
    fontWeight: '500'
    lineHeight: 16px
  mono:
    fontFamily: Geist Mono
    fontSize: 12px
    fontWeight: '400'
    lineHeight: 18px
rounded:
  sm: 7px
  md: 9px
  lg: 12px
  full: 9999px
spacing:
  unit: 4px
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 24px
  xxl: 32px
  sidebar: 240px
  topbar: 56px
---

## 品牌与风格

项目规范助手是本地优先的视频后期项目管理工具，服务于 After Effects、Cinema 4D、
Blender、Premiere Pro 的工程与产出整理。气质应当 **冷静、精确、克制**：像一间收拾
干净的剪辑室，而不是营销仪表盘。

视觉签名是 **冷白灰 + 玉青**：接近中性的冷白画布、纯白卡片、近黑墨色文字，以及只
用于动作 / 选中 / 链接的深玉青。全局不使用渐变、玻璃拟态、装饰插画与投影；层级只用
1px 边框、底色和留白建立。

## 颜色

### 浅色（默认）

- **画布** `#F6F6F7`：冷白灰，不使用暖纸色（RC20 的 `#F6F6F3` 已废弃）。
- **卡片 / 面板** `#FFFFFF`；**下沉面** `#EFEFF1`；**抬起面** `#FBFBFC`。
- **正文墨色** `#141416`。
- **次级文字** `#55585E`（≥6.6:1）。
- **弱化文字** `#676A70`（画布 5.02:1 / 卡片 5.42:1 / 下沉面 4.72:1，全部 ≥4.5）。
- **分隔线** `#E5E6E8`；**强分隔线** `#D6D8DC`。
- **玉青** `#0F766E`；**玉青深** `#0B5C56`；**玉青浅底** `#E6F2F0`。
- **胶囊选中** `#1B1C1F` + 白字（替代 RC21 的纯黑 `#141416`）。

### 深色

- 画布 `#111214`，卡片 `#1A1B1E`，下沉面 `#25272B`，抬起面 `#1F2125`。
- 正文 `#ECEDEF`，次级 `#A6A9AE`，弱化 `#8B8F95`（≥4.6:1）。
- 胶囊选中反相为浅胶囊 `#ECEDEF` + 近黑字 `#141416`。
- 玉青仍为 `#0F766E`，文字链接使用更亮的 `#5FD8CA`。

### 颜色规则

- 玉青只用于动作与选中，不做大面积背景。
- 主按钮悬停统一用 `--primary-hover`（白字对比 ≥4.5:1）；深色下不得用变亮的强调色。
- 表头、时间、备注、计数等信息不得使用低于 4.5:1 的颜色；占位符与版本号不得低于 3:1。
- 主工程 / 重点 / 测试沿用低饱和标记色；主工程行加极淡暖底、重点行加极淡冷底（透明度 ≤0.08），测试与未标记行不加底色；选中行仍以玉青底为准。

## 字体

- 拉丁与数字 Geist，中文 Noto Sans SC / PingFang SC / Microsoft YaHei。
- 路径、版本、日期、文件名使用 Geist Mono 与等宽数字。
- 类型阶：11 / 12 / 13 / 14 / 16 / 20 / 28。正文不低于 13px；表格 13px；元信息 11–12px。
- 项目详情的辅助行固定 12px、次级色、单行、以 `·` 分隔，不使用卡片或底色。

## 布局

- **顶栏**：固定 56px，可拖动；左（侧栏切换 + 品牌）/ 中（四枚导航胶囊绝对居中）/ 右（深浅色开关 + 更新胶囊 + 窗口按钮）。
  深浅色开关 30×30、16px currentColor 线性图标（浅色月亮 / 深色太阳）、tooltip「切换深浅色」，点击即时切换并写回 `config.ui.theme`。
- **导航胶囊**：30px 高、999px 圆角，14px 线性图标 + 8px 间距 + 单行文字；flex 垂直居中，
  文字盒中心与胶囊中心偏差 ≤0.5px。选中近黑实心胶囊，悬停用下沉底色，过渡 180ms。
  图标语义固定：最近改动=时钟、全部项目=网格、项目详情=影片、设置=齿轮；顶部与侧栏共用同一套 20×20 线性 SVG。
- **导航模式**：顶部胶囊（默认）与 240px 左侧栏可切换，选择写入 `config.ui.navLayout` 并重启保留。
  侧栏项 36px 高、9px 圆角、17px 图标；选中为浅玉青底 + 深玉青字，**无左侧竖条**。
- **内容区**：随窗口收缩；右侧检查器与内容并列，默认 380px（可拖 320–560，双击复位），
  整高、只保留 1px 左边框；≤900px 变为贴视口右侧的浮层。
- **页面标题**：24–26px；标题下只允许一行项目编号 / 客户，以及一行 12px 辅助统计。
  全站不出现说明性副标题（`.ph-sub` 已删除）。
- **最近改动**：无表头列表。第一行页头（标题 / 当前项目 chip / 重新扫描 / 分组控件），第二行工具条左侧「全部 AE C4D BL PR + 只看当前项目」、右侧搜索框；行内依次为标记、文件图标、文件名+备注、项目 chip、软件图标、右对齐修改时间。
- **全部项目工具条**：左侧「分组控件 | 1px 分隔线 | 列表/卡片」，右侧「搜索 新建项目 默认值」，两组右对齐。
- **项目图标**：全部项目列表与卡片使用 28px 字母牌，按客户定色（无客户时按项目名）；
  当前项目使用浅玉青底 + 深玉青字，并保留「当前激活」徽标。
- **软件图标**：最近改动行、详情工程「类型」列、产出类型位置统一用 16–18px 真实软件图标（22px 容器，1px 边框、5px 圆角）；
  优先 `app.getFileIcon` 原生 PNG，缺失回退随包 SVG；带 `title` / `aria-label`。
- **详情工程列表**：列依次为 标记 / 工程 / 类型 / 最近修改 / 大小；不设「所在目录」列与表头，
  完整路径只在检查器展示，腾出的宽度全部给工程名。

## 组件

- **按钮**：高 30px（sm 26px），圆角 9px。主按钮玉青底白字，悬停 `--primary-hover`；
  次按钮白底 1px 描边；幽灵按钮透明底。禁用态 `opacity:.45`。
- **输入 / 下拉**：高 30px，1px 描边，白底；聚焦只改边框色并加 2px 浅玉青 outline，不用投影。
- **表格**：表头 32px、下沉面或透明底，11–12px 次级色；行高 54–62px（随间距设置），
  1px 行分隔；悬停用下沉底色 + 1px 内描边；选中用浅玉青底 + 1px 玉青描边，无阴影。
- **卡片**：白底、1px 边框、12px 圆角；悬停只提高边框对比度，不位移、不加投影。
- **检查器**：白底、1px 左边框；标题区与滚动区分层；字段分组之间用 16px 留白与 1px 分隔。
- **对话框**：白底、1px 边框、12px 圆角；遮罩保留 `rgba(15,17,20,.38)`，对话框本身无投影。
- **新建项目**：全部项目页头主按钮 + 空状态入口；弹窗展示只读项目根目录、编号 / 名称 / 客户、完整文件夹名与路径预览、
  以及从 `rules.json` 读取的标准目录清单（8 个一级 + 36 个子目录）；目标已存在时只报错、绝不覆盖，失败回滚已建目录。
  测试模式（任一 `PST_*` 或 `PST_USER_DATA`）绝不迁移开发机 `app/config.json`，配置缺失时只用 `PST_TEST_ROOT` / `PST_E2E_ROOT` 播种测试根；
  新建项目在写入前断言目标位于测试根内，否则直接中止。
- **Toast**：深底浅字、9px 圆角，无投影。
- **设置**：整窗替换主骨架，保留 56px 顶栏与胶囊；左栏 260px，右侧内容最大 760px。
  不设「返回应用」按钮（顶栏胶囊已有设置入口，Esc 仍返回）；导航顺序：项目根目录 / 软件与插件 / 规则模板 / 外观 / 关于。
  时间分组方式首项文案为「相对」（今天 / 昨天 / 本周 / 更早），行为不变。
- **软件与插件**：每款软件一张卡片；图标为 28px，优先使用主进程 `app.getFileIcon` 读取的
  本机真实图标（PNG data URL，系统实际 32×32 / 48×48），读取失败才回退随包 SVG。Premiere Pro 无插件，标注「无需插件」。
- **空状态**：图标 + 标题 + 一句说明 + 一个主操作；不再额外添加副标题。空状态不设说明性副标题（主人口径）。
  空项目在全部项目列表标「空项目」、详情标「空项目 · 待建工程」。

## 动效

- 悬停 / 选中 / 面板切换 120–180ms ease-out；胶囊与分段控件过渡 180ms。
- 侧栏切换 200ms；对话框淡入 160ms；不使用视差、循环装饰动画。
- 尊重 `prefers-reduced-motion` 与外观设置的「减少动效」。

## 内容与语气

- 中文界面，简洁、可执行；按钮用动词开头。
- 不使用解释性副标题；必要说明放在空状态、字段提示或帮助弹层内。
- 路径、版本、日期一律等宽字体；文件路径可复制。
