# SkyDelta

## Route Planner & Live Weather for RFS

SkyDelta 是为 Real Flight Simulator（RFS）玩家打造的航线规划与实时天气伴侣应用。

**当前阶段：免费 Beta，优先邀请测试。**

**核心产品范围：**覆盖所有机场、所有机型，并提供地图、实时天气与机场天气预警。此处说明的是产品必须实现的范围，不代表仓库内的相关数据和功能已经全部完成并验证。
## 🌐 在线体验

👉 **[点击打开 App](https://你的用户名.github.io/rfs-flight-companion)**

## ✨ 功能

| 功能 | 说明 |
|------|------|
| 🗺️ 航线规划 | 输入出发/到达 ICAO 代码，自动获取真实航线 |
| 🌐 大圆地图 | Leaflet 地图实时显示完整航路和航路点 |
| 🌦️ 实时天气 | NOAA 官方 METAR 数据，包含飞行类别 (VFR/IFR) |
| ⚠️ 天气预警 | 自动评估飞行风险等级，每5分钟更新 |
| 📍 航路点列表 | 显示所有途经定位点坐标 |
| ⛽ 燃油计算 | 按机型自动计算油耗和预计时间 |
| 📋 飞行简报 | 一键生成完整飞行前简报，支持复制 |
| ⭐ 热门航线 | 中国/亚洲/国际热门航线一键选择 |

## 📡 数据来源

- **天气**: NOAA Aviation Weather Center（免费，无需注册）
- **航线**: FlightPlanDatabase.com + 本地大圆计算
- **地图**: OpenStreetMap + CartoDB（免费）

## 🚀 使用方法

1. 在 iOS Safari 中打开上方链接
2. 点击「分享」→「添加到主屏幕」即可像 App 一样使用
3. 输入 ICAO 代码（例: `ZBAA` → `VHHH`）
4. 点击「规划航线」

## 📱 iOS 使用技巧

- 在 iPad 上使用 Split View，一边看本 App 一边开 RFS
- 添加到主屏幕后支持全屏模式

## 🔧 本地开发

```bash
git clone https://github.com/你的用户名/rfs-flight-companion
cd rfs-flight-companion
# 用任意静态服务器打开
python3 -m http.server 8080
# 浏览器打开 http://localhost:8080
