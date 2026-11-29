# ProjectSpecTool `rules.json` Schema Reference (v2)

## 1. 顶层结构

```json
{
  "version": 2,
  "schemeName": "规范方案显示名称",
  "formats": { ... },
  "project": { ... },
  "scanApps": [ ... ],
  "scanRoots": {
    "draftFolderName": "00_测试草稿",
    "excludeDirs": [ "缓存或渲染输出目录名" ]
  },
  "folders": [ "相对路径1", "相对路径2" ],
  "namingRules": [ ... ]
}
```

---

## 2. `formats` 格式规范

| 字段 | 类型 | 说明 | 示例 |
|---|---|---|---|
| `dateFormat` | string | 日期格式，支持 `yyyyMMdd` / `yyMMdd` / `yyyy-MM-dd` / `yyyy_MM_dd` | `"yyyyMMdd"` |
| `seqDigits` | int (1~4) | `{SEQ}` 当天递增序号位数 | `2` (`01`), `3` (`001`) |
| `versionPrefix` | string | 版本号前缀字母 | `"V"` 或 `"v"` |
| `versionDigits` | int (1~4) | 主版本号位数 | `2` (`V01`), `3` (`v001`) |
| `minorSeparator` | string | 小版本分隔符 | `"_"` (`V01_01`) 或 `"."` (`v01.1`) |
| `minorDigits` | int (1~4) | 小版本号位数 | `2` 或 `1` |
| `finalTag` | string | 终版按钮与终版标签文字 | `"VF"` / `"FINAL"` / `"Master"` |
| `prefixMode` | string | 自动提取前缀方式：`smart_cn` / `client_project` / `project_only` / `client_only` | `"smart_cn"` |
| `cleanEmptySeparators` | bool | 当某占位符为空时自动清理多余 `_` / `-` | `true` |

---

## 3. `project` 项目建项规则

| 字段 | 类型 | 说明 |
|---|---|---|
| `idPrefix` | string | 编号前缀（如 `"P"`、`"PRJ"`） |
| `idDigits` | int (1~6) | 编号位数（如 `3` → `P001`） |
| `folderTemplate` | string | 根文件夹名模板，支持 `{ID}` `{DATE}` `{CLIENT}` `{PROJECT}`，以及可选段 `{_CLIENT}` `{_ID}` `{_PROJECT}`（有值才拼接 `_值`，为空自动省略不报错）。若模板中不含 `{ID}`，建项时不强制填写编号。 |
| `categories` | string[] *(可选)* | 项目顶层分组目录（如 `["商业项目", "个人项目"]`）。非空时桌面端【1. 新建项目】会自动出现「所属分组」下拉，创建在 `<projectsRoot>/<分组>/<项目目录>` 下。 |
| `defaultProjectTypes` | string[] | 新建项目「作品类型(标签)」下拉的共用预设 |
| `defaultProjectTypesByCategory` | object *(可选)* | 按分组各给一份作品类型：`{ "商单合作": ["品牌宣传片", "产品TVC"], "自媒体日常": ["口播测评", "Vlog日常"] }`。键必须与 `categories` 完全一致；某分组没配就回退到 `defaultProjectTypes`。用户在该分组里点「自定义」改过的，存在 `config.json` 的 `customProjectTypesByCategory`，优先于这里的预设。 |
| `defaultResolutions` | string[] | 常用分辨率预设 |

---

## 4. `scanApps` 与 `scanRoots`

- `scanApps`: 工程总览页签要扫描的软件类型数组，每项包含：
  - `kind`: 简短标识（如 `"PR"`, `"AE"`, `"CG"`, `"C4D"`, `"BLENDER"`）
  - `label`: 下拉筛选显示名称（如 `"AE 工程"`、`"三维 (C4D+BL)"`）
  - `dir`: 相对项目根目录的扫描路径（如 `"03_AE合成工程"`）
  - `ext`: 主工程扩展名（如 `".aep"`）
  - `exts` *(可选)*: 多扩展名数组（如 `[".c4d", ".blend"]`，用于 C4D 与 Blender 共用同一目录时；若 C4D 与 Blender 分目录，可分别配 `"C4D"` 与 `"BLENDER"` 两项）
  - `excludeDirs` *(可选)*: 该软件扫描时额外跳过的子目录名数组
- `scanRoots.draftFolderName`: 测试草稿目录名（如 `"00_测试草稿"` 或 `"_WIP"`），命中该目录名时列表会自动归类为 `测试`。
- `scanRoots.excludeDirs` *(可选)*: 全局扫描工程时跳过的目录名数组（如渲染输出、缓存、素材、贴图、备份目录，避免扫描大量渲染序列帧）。

---

## 5. `folders` 目录树

- 相对项目根目录的子目录列表，建议使用 Windows 反斜杠 `\\`（在 JSON 中写为 `\\`）。
- 禁止绝对路径、禁止 `..`、禁止非法文件名字符 `* ? " < > |`。

---

## 6. `namingRules` 命名与输出规则

每条规则为一个对象：

| 字段 | 必填 | 说明 |
|---|---|---|
| `key` | 是 | 唯一英文标识（字母/数字/下划线）。保存主规则通常使用 `AE_PROJ` / `CG_PROJ` / `BL_PROJ`（或通过 `targetApps` 指定）。 |
| `label` | 是 | 界面按钮/下拉显示名称（如 `"竖屏成片(9:16)"`） |
| `dir` | 是 | 目标相对目录（支持日期/内容/序号占位符，如 `"02_CG\\RENDERS\\{D}_{SEQ}"`） |
| `template` | 是 | 文件名模板（不含扩展名）。**若用于 C4D/Blender 序列前缀且需要末尾下划线，请以 `_` 结尾**（如 `"{O}_{SEQ}_"`）。 |
| `defaultContent` | 否 | `{O}` 为空时使用的默认内容名（可为 `""`） |
| `defaultExt` | 否 | 默认扩展名（如 `".aep"`、`".mp4"`、`""`） |
| `contentLabel` | 否 | 界面输入框标签覆盖（用于保存主规则，如 `"镜头号"` 替代默认的 `"模块名"` / `"场景名"`） |
| `targetApps` | 是 | 适用端数组，决定规则出现在哪里：<br>• `"desktop"`: 桌面端【3. 文件改名与归档】下拉<br>• `"ae_save"`: AE 工程保存主规则（可多条，面板会出现「存到」下拉）<br>• `"ae_output"`: **AE 面板动态生成的输出按钮**（按数组顺序排列）<br>• `"c4d_save"`: C4D 工程保存主规则（若未单独配 `blender_save`，Blender 也会共用此规则）<br>• `"c4d_render"`: **C4D 渲染输出预设**（若未单独配 `blender_render`，Blender 也会共用）<br>• `"blender_save"`: *(可选)* Blender 独立保存主规则（仅当 Blender 与 C4D 路径/命名不同时配置）<br>• `"blender_render"`: *(可选)* Blender 独立渲染输出预设 |
| `draftDir` | 否 | 测试草稿存放目录。**AE 面板只在规则写了这一项时才显示「存测试草稿」按钮**，不会替用户编一个 `00_测试草稿` |
| `draftTemplate` | 否 | 测试草稿文件名模板（仅 `AE_PROJ` / `CG_PROJ`） |
| `conflictTemplate` | 否 | 输出文件重名时的兜底模板（如 `"{P}_{V}_{D}_{SEQ}_{R}"`） |
| `useFinalTag` | 否 | `true` 时该输出规则用 `formats.finalTag`（终版标记）当 `{V}`。不写则按模板是否含 `finalTag` 字面量判断 |

### `targetApps` 与「面板长什么样」

AE 面板**完全由 `targetApps` 渲染**，代码里没有任何固定的“工程保存 / 一键输出”区块：

- 有几条 `ae_save`，保存区就有几个「存到」选项（1 条时不显示下拉）
- 有几条 `ae_output`，就生成几个输出按钮，按钮文字即 `label`
- 一条 AE 标记都没有时，面板显示“你的规范里没有 AE 工程文件”，并停用按钮，**不会回退到内置的 `03_AE合成工程`**

推断规则（只在**整份规范一条 `ae_*` 都没写**时生效）：`defaultExt` 为 `.aep` 的规则当作保存入口；`.mp4/.mov/.png/...` 等媒体扩展名当作输出。此时面板会标注“按扩展名推断”。已经被 `c4d_*` / `blender_*` / `pr_*` 等标记认领的规则不会被拉进 AE。

> 因此写规范时**务必显式标 `targetApps`**。推断只是给老规范的救生索，不是推荐做法。

### 文件模板可用占位符
- `{P}`: 项目前缀（短名）
- `{O}`: 内容 / 模块 / 场景 / 镜头名
- `{_O}`: 当 `{O}` 非空时自动拼为 `_内容`，为空时自动省略
- `{V}`: 版本号（保存时自动递增；C4D/Blender 渲染规则使用 `{V}` 时会自动读取当前工程文件名中的版本号；或终版标签 `finalTag`）
- `{D}`: 当天日期（按 `formats.dateFormat` 格式化）
- `{A}`: 制作人署名
- `{R}`: 分辨率（AE 自动识别当前合成分辨率）
- `{SEQ}`: 当天递增流水序号（按 `formats.seqDigits` 补零）
