# 碰个局

[进入单机游戏厅](https://cutekillerxk.github.io/PengGeJu/) · [自动测试和发布](https://github.com/cutekillerxk/PengGeJu/actions/workflows/pages.yml)

朋友围坐一桌，手机负责发牌、计时、投票和记分。一人建房，其他人扫码或输入房号，在同一桌里切换玩法。单机游戏厅免登录，点一张封面即可与机器人开局。

[![单机游戏厅](docs/preview.png)](https://cutekillerxk.github.io/PengGeJu/)

| 玩法 | 联机人数 | 单机初始配置 |
| --- | --- | --- |
| 谁是卧底 | 3–12 | 5 人，文字线索与投票 |
| UNO | 2–10 | 4 人，可调整房规 |
| 斗地主 | 3 | 3 人，递增叫分、结算明牌 |
| 德州扑克 | 2–9 | 6 人，连续牌局、可调盲注 |
| 拆弹搭档 | 4–10，偶数 | 2 对 2，共享队友情报 |

## v0.14.0 桌上互动

点其他玩家的头像，可以送花、扔番茄、扔鸡蛋、碰杯、击掌或撒金币。道具会从发送者飞到对方座位，配合落点动画和音效。互动只做展示，金币不影响分数。可在菜单关闭互动或减少动效。

炸弹、王炸、全下、亮牌、剩一张牌、罚摸多张、拆弹、队友救援和卧底揭晓，都能在对应玩家头像旁看到反馈。

<p>
  <img src="docs/gift-menu.png" width="29%" alt="选择道具">
  <img src="docs/gift-flight.png" width="29%" alt="飞向玩家">
  <img src="docs/gift-hit.png" width="29%" alt="命中反馈">
</p>

## 本地联机

使用 Node.js 24 和 npm。在项目根目录运行以下命令。

```sh
npm ci
npm run build
npm start
```

在电脑访问 [本地游戏厅](http://127.0.0.1:8788/)，同一局域网的手机可打开终端给出的网址。Windows 也可双击 `启动试玩.cmd`。开发服务器用于受信任的本地网络。联机房间和账号由服务器管理，数据默认写入 `.data/`，可用 `PG_DATA_DIR` 指定独立目录。更新前端后需重新构建并重启服务。

普通构建同时生成 `web/` 与微信小游戏开发目录 `wechat/`。开发者工具可以导入后者。使用自己的 `WX_APPID`、`WX_SOCKET` 和逗号分隔的 `GAMES` 配置运行 `npm run build:release`。候选包默认只包含谁是卧底。

## 单机网页

```sh
npm run build:pages
npm run test:pages
```

构建产物位于 `dist/pages/`。可以通过静态 HTTP 服务打开该目录，也可以发布到 GitHub Pages。网页复用同一套房间、游戏引擎、倒计时和结算逻辑，使用规则机器人与内置词库。牌局在浏览器内存中运行，刷新或离开会清空本次战报。它没有联机入口，也不会向联机服务发送请求。

主分支每次推送后，GitHub Actions 执行构建、单元测试和浏览器试玩检查，通过后发布静态目录。工作流不更新联机服务器。自行搭建时，将仓库的 Pages 来源设为 GitHub Actions。

## 开发与验证

| 命令 | 内容 |
| --- | --- |
| `npm test` | 规则、机器人、房间权限、会话恢复、数据隔离、单机适配 |
| `npm run test:playtests` | Chrome 多端交互回归，使用临时服务和独立数据库 |
| `npm run test:gifts` | 双端互动道具、静音、隐藏互动与小屏操作 |
| `npm run test:viewer` | 模拟数据验证用户管理页面与权限 |
| `npm run test:release` | 验证微信与网页候选包的游戏及资源隔离 |
| `python3 -B scripts/test-backup.py` | 使用临时数据检验备份与恢复 |

浏览器检查需要 Chrome。部分模型测试需先安装可选依赖。联机版支持 `npm run bots:ddz` 安装 DouZero，`npm run bots:model` 安装德州模型。仓库提供加载和校验代码，权重单独下载。使用前请查阅 [DouZero 许可](server/bots/douzero-LICENSE.txt) 与 [FullHouse 许可](server/bots/fullhouse-LICENSE.txt)。

- `client/` 包含共享画布、动画、声音，以及浏览器和微信适配层。
- `server/` 包含 WebSocket 房间、游戏规则、机器人、SQLite 存储与管理接口。
- `showcase/` 和 `offline/` 分别是游戏厅首页和浏览器内存适配层。
- `admin/`、`deploy/` 和 `scripts/` 包含管理页面、部署模板及构建测试工具。Windows 管理端从当前用户的本地 PengGeJu 配置目录读取 `viewer-url.txt` 与加密凭据，未配置时拒绝连接。

请将服务器配置、访问凭据、实际玩家数据、邀请二维码和备份保留在仓库之外。所有游戏筹码和积分仅用于娱乐。
