# 短剧跑量看板

> **使用前请先读 [DISCLAIMER.md](DISCLAIMER.md)**：本插件仅作技术辅助，播放量数据、推演结果与导出内容的准确性和合规性由使用者负责；自动抓取需遵守平台协议与当地法律，账号风险由使用者承担。
>
> **仓库只含插件代码**：你的剧名、播放量等数据只存在浏览器 localStorage，导出文件写到你自己选的目录，都不会进入本仓库。提交前可跑 `privacy.mjs` 自查。

一个多项目看板：一部剧一个项目，随时填当前总播放量，自动算趋势、预计落点和三档概率。抓取由插件自己管理的浏览器完成，不需要手动开 Chrome。

## 结构

| 文件 | 作用 |
|---|---|
| `index.js` | 插件入口：注册 `drama_forecast` 工具和本地路由 |
| `browser.mjs` | 浏览器管理：启动 Chrome/Edge、登录、抓取 |
| `update.mjs` | 自更新：从 GitHub 拉清单、校验哈希、覆盖文件 |
| `usage.mjs` | 余额和 token 用量（会话事件汇总） |
| `export.mjs` | 导出：生成 .docx（Word）和 .txt（播放量原始数据） |
| `model.mjs` | 计算内核：趋势、衰减、蒙特卡洛、当日收盘预测、按日聚合、经验时序规则（融合） |
| `ui.js` | 面板界面源码 |
| `client.js` | 面板界面构建产物（浏览器实际加载这个） |
| `build-client.mjs` | 把 model + ui 内联成 client.js |
| `smoke.mjs` | 用桩 React 跑的交互冒烟测试 |

## 抓取链路

1. 面板点「从抖音抓取并记录」→ `GET /api/drama-forecast/collect`
2. `browser.mjs` 复用或启动一个**插件专属**浏览器（Chrome 优先，失败切 Edge）
3. 检查登录 Cookie；没登录返回 `{ login: false }`
4. 面板调 `GET /api/drama-forecast/login`：浏览器窗口移到屏幕内、打开抖音登录框
5. 面板每 1.5 秒轮询 `GET /api/drama-forecast/login/status`：`waiting` / `scanned` / `success`
6. 登录成功后窗口移出屏幕，自动重试抓取

所有本地路由都会拒绝带外部 `Origin` 的请求，防止别的网页偷偷触发抓取/更新。

浏览器配置目录：`%USERPROFILE%\.dsh\drama-forecast-browser\<chrome|edge>\`，登录态持久化。`last-browser.json` 记录上次用的浏览器，避免来回切换。

### 采集方式（可切换）

面板的「采集方式」有两种，选择存在 localStorage `drama-forecast/collect-mode/v1`，默认 `favorites`：

- `favorites`：抖音个人页 → 收藏 → 短剧 → 翻页读取所有剧卡 → 按剧名匹配。
- `search`：项目名加 `#` 搜索 → 点开搜索结果里的视频 → 弹层左下角「短剧 · 剧名」入口 → 右侧短剧卡读「X万次播放」→ 按剧名相似度匹配。搜索可能弹滑块验证：把浏览器窗口显示出来，等用户完成后继续（最长约 150 秒），超时返回 `needVerify`。

路由：`GET /api/drama-forecast/collect?name=<剧名>&mode=favorites|search`。

## 数据模型

- 项目：`{ id, name, category, platform, genre, episodes, snapshots }`
- `snapshots: [{ t, total }]`，累计总播放的时间序列
- 按日汇总：每天取最后一条，**00:30 以内算前一天**
- 预测：可比天数 ≥ 3 时，按发布后第 30 天为视窗做蒙特卡洛外推

## 版本与兼容

| 插件版本 | 对应 DSH | 日期 | 主要变化 |
| --- | --- | --- | --- |
| 0.13.0 | 0.4.0-rc.2 | 2026-12-30 | 适配 DSH 0.4.0-rc.2：engines.dsh 改为 ^0.4.0-rc.2 |
| 0.12.4 | 0.3.0-rc.4 | 2026-12-22 | 尾段超限改用历史日内进度曲线分摊；整天缺失用日增衰减+曲线估算 |
| 0.12.3 | 0.3.0-rc.4 | 2026-12-22 | 推算行改为每次从真实记录重算；打开项目即按新公式修正旧推算 |
| 0.12.2 | 0.3.0-rc.4 | 2026-12-22 | 尾段估计过大时按时间比例分摊，不再吞掉次日增长 |
| 0.12.1 | 0.3.0-rc.3 | 2026-12-19 | 修复搜索采集的页面加载竞态；多标签页时激活工作页并轮询等待 |
| 0.12.0 | 0.3.0-rc.3 | 2026-12-17 | 新增站内搜索采集方式（收藏列表 / 站内搜索 可切换） |
| 0.11.0 | 0.3.0-rc.3 | 2026-12-17 | 适配 DSH 0.3.0-rc.3：声明 engines.dsh，React 19 客户端校验 |
| 0.10.2 | 0.2.2-rc.5 | 2026-12-14 | 启动时等待后台服务就绪，重启 DSH 不再需要手动开关插件 |
| 0.2.0 | 0.2.2-rc.5 | 2026-12-12 | 浏览器托管、扫码登录、00:30 日切、双曲线趋势、当日收盘预测、Host 自检 |
| 0.1.0 | 0.2.2-rc.5 | 2026-12-11 | 首个可用版本 |

插件与 DSH 的 Host API 绑定；`package.json` 的 `engines.dsh` 声明了兼容范围（当前 `^0.3.0-rc.3`），DSH 大版本升级后先在设置里确认插件是否仍为 active。

DSH 0.3 起内置「聊天」模式只提供网页搜索/抓取工具；`drama_forecast` 工具需要标准模式会话。面板本身不受影响。

## 发版

1. 改代码
2. `package.json` 的 `version` 加一版
3. 跑 `release.mjs` 生成 `version.json`（含每个文件的 sha256 和对应 DSH 版本）
4. 提交并推送到 GitHub
5. 老用户点面板里的「检查更新」即可拉取

```powershell
$env:ELECTRON_RUN_AS_NODE='1'
& "<DSH 安装目录>\DeepSeek Harness.exe" release.mjs --dsh 0.4.0-rc.2 --notes "本次更新说明"
```

## 开发

```powershell
$env:ELECTRON_RUN_AS_NODE='1'
& "<DSH 安装目录>\DeepSeek Harness.exe" build-client.mjs
& "<DSH 安装目录>\DeepSeek Harness.exe" smoke.mjs
& "<DSH 安装目录>\DeepSeek Harness.exe" integration.mjs
& "<DSH 安装目录>\DeepSeek Harness.exe" privacy.mjs
```

改动 `index.js`、`browser.mjs` 或 `model.mjs` 后，需要在 DSH 里把插件关一次再开一次，Host 才会加载新代码；只改 `ui.js`/`client.js` 则刷新页面即可。
