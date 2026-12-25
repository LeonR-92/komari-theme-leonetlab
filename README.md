<h1 align="center">Komari Observatory</h1>

<p align="center">
  面向 <a href="https://github.com/komari-monitor/komari">Komari Monitor</a> 的双风格监控主题，内置「观测台」与「暖纸志」两套界面，可在页面内实时切换。
</p>

<p align="center">
  <a href="https://github.com/LeonR-92/komari-theme-leonetlab/releases/latest">
    <img src="https://img.shields.io/github/v/release/LeonR-92/komari-theme-leonetlab?style=flat-square&label=Release" alt="Latest Release" />
  </a>
  <img src="https://img.shields.io/badge/Komari-1.2.5%20~%201.7.x-3b82f6?style=flat-square" alt="Komari Compatibility" />
  <a href="./LICENSE">
    <img src="https://img.shields.io/badge/License-MITNC--1.0-57534e?style=flat-square" alt="License MITNC-1.0" />
  </a>
</p>

<p align="center">
  <img src="./docs/preview.png" alt="Komari Observatory 观测台与暖纸志双风格预览" width="100%" />
</p>

## 特点

- **双界面与多配色**：「观测台」（8 套配色）与「暖纸志」（6 套纸墨配色）均可独立切换亮 / 暗 / 跟随系统，并在后台设置全站默认风格。
- **节点视图与筛选**：卡片与三态排序列表视图共享搜索、分组、地区与标签筛选（支持中文地区名与 URL 参数同步），内置 `/` 搜索、`?` 快捷键面板、`k` 快速切节点及 `[` / `]` 翻页。
- **3D 地球与图表**：基于 COBE 的交互式地球（支持地区筛选与缩放），详情页提供 CPU / 内存 / 磁盘 / 网络 / 多卡 GPU / 进程 / 连接与系统温度曲线，以及支持独显与 `1h`–`30d` 窗口的延迟与丢包图表。
- **移动端与兼容性**：适配手机 / 平板安全区与 Retina 高分屏渲染，支持流量周期重置与到期统计，自动继承 Komari 站点 Favicon / Logo 作为 PWA 图标；主适配 Komari `1.7.0` / `1.6.2`，向后兼容至 `1.2.5`。

<details>
<summary>查看详情页与延迟图表截图</summary>
<br />
<p align="center">
  <img src="./docs/preview-charts.png" alt="延迟分析弹窗与节点详情图表预览" width="100%" />
</p>
</details>

## 安装

### 方式一：后台直接拉取

在 Komari 后台进入 **设置 → 主题管理**，添加以下仓库地址并启用 **Komari Observatory**：

```text
https://github.com/LeonR-92/komari-theme-leonetlab
```

### 方式二：手动上传构建包

前往 [Releases](https://github.com/LeonR-92/komari-theme-leonetlab/releases/latest) 下载最新的 `komari-theme-leonetlab-build-v*.zip`，在 **设置 → 主题管理** 中上传并启用。

## 配置说明

- 所有外观、品牌文案、默认风格、地球展示模式、背景图 / 视频及扩展监控开关均位于 Komari 后台托管主题设置中；品牌名称、说明与图标留空时自动沿用站点设置。
- 主题设置内容对访客公开，请勿在配置项中填写密钥或私密地址。
- 访客信息卡片会请求公开的 IP 归属地接口，可在后台随时关闭；本主题不注册 Service Worker，也不缓存业务 API / RPC 数据。

## 本地开发

环境要求：Node.js `^20.19.0 || >=22.12.0`

```bash
npm install
npm run dev
npm run lint
npm run build
npm run validate
npm run smoke:1.6.2
```

## 鸣谢与协议

基于 Tokinx 的 [Komari Emerald](https://github.com/Tokinx/komari-theme-emerald)（MIT）衍生开发，使用 [Vue 3](https://vuejs.org/)、[Vite](https://vite.dev/)、[Reka UI](https://reka-ui.com/)、[Tailwind CSS v4](https://tailwindcss.com/)、[COBE](https://cobe.vercel.app/) 与 [ECharts](https://echarts.apache.org/)。内置字体（[Google Sans Flex](https://fontsource.org/fonts/google-sans-flex)、[JetBrains Mono](https://fontsource.org/fonts/jetbrains-mono)）遵循 [SIL OFL 1.1](public/THIRD_PARTY_FONT_LICENSES.txt)。

本项目采用 [MIT + NO CLAUDE License（MITNC-1.0 / `LicenseRef-MITNC-1.0`）](./LICENSE)（[协议原文](https://github.com/the-shop/mitnc)），在保留 MIT 自由许可条款的基础上排除 Anthropic, PBC；上游 Komari Emerald 原有版权声明继续沿用 MIT。
