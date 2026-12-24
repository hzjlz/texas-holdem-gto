# GTO Lab · 德州扑克 GTO 策略与胜率计算器

基于 React + TypeScript + Vite + Tailwind CSS 的纯前端德州扑克 GTO 范围矩阵、高速蒙特卡洛/精确枚举胜率引擎与翻后 CFR 近似求解器。

## 核心功能

- **13×13 交互式翻前 GTO 范围矩阵**
  - 支持 6-Max / 9-Max / Heads-Up 桌型、Ante 开关及 UTG ~ BB 全位置
  - 覆盖 RFI、vs RFI（防守 / 3-Bet）、vs 3-Bet、vs 4-Bet、SB vs BB 盲注战
  - 筹码深度支持 **20BB / 40BB / 60BB / 100BB / 150BB / 200BB** 动态策略调整
  - 支持 **GTO 均衡 / 紧凶 (TAG) / 松凶 (LAG) / 剥削跟注站 / 剥削紧弱 / ICM 泡沫期** 6 种策略模型
  - 内置自定义范围画板（可拖拽涂色 + 权重笔刷），支持标准扑克范围字符串导入/导出（如 `AA-TT, AKs-ATs, KQs, 87s:0.5`）
- **实时胜率预测引擎 (Web Worker)**
  - 位运算 7 张牌高速牌力评估器，支持 Hand vs Hand、Hand vs Range、Range vs Range
  - Flop / Turn / River 单手牌对战自动启用**精确枚举**，其余场景采用 Web Worker 高速蒙特卡洛采样
  - 实时展示胜率、平局率、河牌成牌分布对比、坚果优势（≥顺子）及牌面质地分析
- **翻后 GTO 近似求解器 (CFR Regret-Matching)**
  - 自定义底池、有效后手筹码、面对下注尺度、位置优势（IP / OOP）与对手范围
  - 计算 SPR、MDF（最小防守频率）、底池赔率、Alpha 弃牌率阈值以及各下注尺度的混合频率与期望收益 (EV)

## 本地运行

```bash
npm install
npm run dev
```

## 测试与构建

```bash
npm run typecheck
npm test
npm run build
```
