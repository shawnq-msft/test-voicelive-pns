# Azure Voice Live 降噪（PNS / DNS）、动态 VAD 与语义 EOU 基准测试报告

- **Run ID**: `full_matrix_v1`
- **生成时间**: 2026-12-14T11:13:11.776Z
- **Endpoint / Region**: `https://<your-resource>.cognitiveservices.azure.com` (`eastus2`)
- **API Version / Model / Agent Voice**: `2026-07-15` / `gpt-realtime-2.1` / `zh-CN-XiaoxiaoMultilingualNeural`
- **总计评测运行**: 102 次多轮实测对话（平衡 6×11 消融矩阵 66 场 + 重点场景 `r2–r3` 稳定性复测 36 场） | 总时长 198.49 分钟 | 总计费（列表价） **$10.9348** | 加权单价 **$0.0551/min**
- **交互式双声道试听台（GitHub Pages 在线体验）**: [https://shawnq-msft.github.io/test-voicelive-pns/](https://shawnq-msft.github.io/test-voicelive-pns/)（本地镜像：[index.html](../index.html)）
- **机器可读汇总数据**: [summary.json](../results/full_matrix_v1/summary.json) · [results.csv](../results/full_matrix_v1/results.csv)

## 1. 核心结论：推荐配置 (`C5_recommended`) vs 默认配置 (`C0_default`)

### 1.1 全 11 场景平衡单轮对决（`r1`, 11 场景 × 1 轮，1:1 严格对齐）

| 核心指标 | C0_default (默认配置, n=11) | C5_recommended (推荐配置, n=11) | 差异 (C5 − C0) |
|---|---:|---:|---|
| **零响应死锁场次 (0-response / $0)** | 3/11 | **1/11** | -2（C5 少 2 次） |
| **业务 Tool 调用与槽位准确率 (越高越好)** | 31/48 (64.6%) | **39/48 (81.3%)** | +16.7 pp |
| **核心槽位/关键词召回率 (越高越好)** | 59.9% | **68.1%** | +8.3 pp |
| **封顶平均 CER (min(CER,100%), 越低越好)** | 44.8% | **34.6%** | -10.2 pp |
| **中位 CER / 原始平均 CER** | 43.9% / 44.8% | **28.3%** / 48.4% | 原始受无上限插话转写放大 |
| **旁人内容泄漏次数 (越低越好)** | 3 *(含 3 场死锁 0 转写)* | **7** | +4（C5 多 4 次） |
| **空闲期误触发 (旁人/瞬态噪音)** | 1/8 (12.5%) | **2/8 (25.0%)** | +12.5 pp |
| **AI 播报期总误打断 (越低越好)** | 2/5 (40.0%) | **3/8 (37.5%)** | -2.5 pp |
| ↳ 播报期旁人插话误打断 | 1/1 (100.0%) | 3/4 (75.0%) | -25.0 pp |
| ↳ 播报期主说话人附和("嗯好的")误打断 | 1/1 (100.0%) | **0/1 (0.0%)** | -100.0 pp |
| ↳ 播报期纯非人声瞬态噪音误打断 | 0/3 (0.0%) | **0/3 (0.0%)** | +0.0 pp |
| **真实打断成功召回 (越高越好)** | 0/1 (0.0%) | **1/1 (100.0%)** | +100.0 pp |
| **EOU 句中停顿(1.4–1.5s)过早抢话次数** | 2/3 (66.7%) | **1/3 (33.3%)** | -33.3 pp |
| **首包音频延迟中位数** | 1600 ms | 2100 ms | — |
| **真实打断止音延迟中位数** | — | 1300 ms | — |
| **有效对话单价 / 含死锁加权单价 (USD/min)** | $0.0712 / $0.0318 | **$0.0817** / $0.0761 | C0 含 $0 死锁拉低总均值 |

### 1.2 核心 9 场景 3 轮稳定性复测汇总（`r1–r3`, 共 54 场）

> 覆盖场景：`S0_clean_baseline`、`S1_exhibition_human_15db`、`S2_exhibition_human_5db`、`S5_nonhuman_steady_wind_rain`、`S6_nonhuman_impulsive_transients`、`S7_nonhuman_bgm_music`、`S8_car_quiet_to_open_window_nonhuman`、`S9_car_quiet_to_open_window_hybrid`、`S10_duplex_vad_eou_stress`。每场景每配置连续实测 3 轮，验证关键结论非单次随机波动。

| 核心指标 | C0_default (默认配置, n=27) | C5_recommended (推荐配置, n=27) | 差异 (C5 − C0) |
|---|---:|---:|---|
| **零响应死锁场次 (0-response / $0)** | 3/27 | **0/27** | -3（C5 少 3 次） |
| **业务 Tool 调用与槽位准确率 (越高越好)** | 98/126 (77.8%) | **115/126 (91.3%)** | +13.5 pp |
| **核心槽位/关键词召回率 (越高越好)** | 73.0% | **82.1%** | +9.1 pp |
| **封顶平均 CER (min(CER,100%), 越低越好)** | 30.8% | **23.0%** | -7.8 pp |
| **中位 CER / 原始平均 CER** | 15.3% / 30.8% | **12.6%** / 23.0% | 原始受无上限插话转写放大 |
| **旁人内容泄漏次数 (越低越好)** | 6 *(含 3 场死锁 0 转写)* | **16** | +10（C5 多 10 次） |
| **空闲期误触发 (旁人/瞬态噪音)** | 3/18 (16.7%) | **4/18 (22.2%)** | +5.6 pp |
| **AI 播报期总误打断 (越低越好)** | 6/15 (40.0%) | **9/24 (37.5%)** | -2.5 pp |
| ↳ 播报期旁人插话误打断 | 3/3 (100.0%) | 9/12 (75.0%) | -25.0 pp |
| ↳ 播报期主说话人附和("嗯好的")误打断 | 3/3 (100.0%) | **0/3 (0.0%)** | -100.0 pp |
| ↳ 播报期纯非人声瞬态噪音误打断 | 0/9 (0.0%) | **0/9 (0.0%)** | +0.0 pp |
| **真实打断成功召回 (越高越好)** | 1/3 (33.3%) | **3/3 (100.0%)** | +66.7 pp |
| **EOU 句中停顿(1.4–1.5s)过早抢话次数** | 4/9 (44.4%) | **2/9 (22.2%)** | -22.2 pp |
| **首包音频延迟中位数** | 1800 ms | 2100 ms | — |
| **真实打断止音延迟中位数** | 400 ms | 1300 ms | — |
| **有效对话单价 / 含死锁加权单价 (USD/min)** | $0.0656 / $0.0474 | **$0.0804** / $0.0804 | C0 含 $0 死锁拉低总均值 |

> **统计透明度说明（Deadlock / Survivorship Bias）**：在连续高噪展会人声场景（`S2` +5dB、`S3` 0dB、`S4` -5dB）下，`C0_default`（`server_vad` 且无降噪）会出现 **VAD 永远无法判定语音结束的零响应死锁**（整场对话 0 条转写、0 次工具调用、0 费用、`~5 min` 空等超时）。若直接看原始均值，死锁会导致 `C0_default` 的旁人泄漏计数为 0 且总计费被 `$0` 场次拉低，而活跃配置在极端 `-5 dB` 下若偶发转写旁人长句则会令未封顶的原始平均 CER 超过 100%。因此本报告同时展示 **零响应死锁场次**、**封顶 CER (`min(CER, 100%)`)**、**中位 CER** 与 **有效对话单价（剔除 $0 死锁场次）**。

## 2. 六组消融配置全景对比（严格平衡 `r1` 66 场：Denoise × Detection Input × Dynamic VAD × EOU）

| Config | 配置说明 | Runs (P/Pt/F/E · 死锁) | 封顶 CER (中位 / 原始) | 关键词召回 | Tool 准确率 | 旁人泄漏 | 空闲误触发 | 播报误打断 (旁/附/非人) | 真实打断 | EOU 抢话 | 首包延迟 | 有效单价 (总加权) |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `C0_default` | 默认配置 (无降噪 + server_vad) | 11 (3/1/7/0 · 3锁) | 44.8% (43.9% / 44.8%) | 59.9% | 31/48 (64.6%) | 3 | 1/8 (12.5%) | 1/1 · 1/1 · 0/3 | 0/1 (0.0%) | 2/3 (66.7%) | 1600 ms | $0.0712 ($0.0318) |
| `C1_default_dns` | 默认 VAD + 标准深度降噪 (azure_deep_noise_suppression) | 11 (2/4/5/0 · 3锁) | 45.5% (30.3% / 45.5%) | 58.9% | 36/48 (75.0%) | 2 | 1/8 (12.5%) | 2/2 · 1/1 · 0/3 | 1/1 (100.0%) | 2/3 (66.7%) | 2100 ms | $0.0761 ($0.0347) |
| `C2_headset_mas_svad` | Headset 近讲降噪 (mas_dns) + 普通语义 VAD | 11 (2/6/3/0 · 0锁) | 35.0% (17.2% / 51.9%) | 71.9% | 39/48 (81.3%) | 7 | 3/8 (37.5%) | 3/3 · 1/1 · 0/3 | 1/1 (100.0%) | 0/3 (0.0%) | 2200 ms | $0.0712 ($0.0712) |
| `C3_pns_rawec_full` | PNS (raw_ec) + Dynamic VAD + Decision-1.1 EOU | 11 (3/3/5/0 · 2锁) | 41.2% (31.6% / 139.1%) | 68.8% | 35/48 (72.9%) | 4 | 1/8 (12.5%) | 2/3 · 0/1 · 0/3 | 1/1 (100.0%) | 1/3 (33.3%) | 2000 ms | $0.0775 ($0.0478) |
| `C4_pns_mas_plain_svad` | PNS (mas_dns) + 普通语义 VAD (无 Dynamic VAD/EOU) | 11 (3/4/4/0 · 0锁) | 39.8% (31.6% / 54.6%) | 70.0% | 39/48 (81.3%) | 6 | 3/8 (37.5%) | 3/3 · 1/1 · 0/3 | 1/1 (100.0%) | 2/3 (66.7%) | 2100 ms | $0.0723 ($0.0723) |
| `C5_recommended` | 推荐配置 (PNS mas_dns + Dynamic VAD + Decision-1.1 + Streaming ASR) | 11 (3/4/4/0 · 1锁) | 34.6% (28.3% / 48.4%) | 68.1% | 39/48 (81.3%) | 7 | 2/8 (25.0%) | 3/4 · 0/1 · 0/3 | 1/1 (100.0%) | 1/3 (33.3%) | 2100 ms | $0.0817 ($0.0761) |

## 3. 分场景大类表现拆解（平衡 `r1` 六配置对比）

### 3.0 无噪音纯净基线（S0 ∞ dB Clean Baseline：4 轮车内控制 + 问答混合交互，7 工具全验证）

| Config | 死锁 | 封顶 CER (原始) | 关键词召回 | Tool 准确率 | 旁人泄漏 | 空闲误触发 | 播报误打断 (旁/附/非人) | 真实打断 | EOU 抢话 | 首包延迟 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `C0_default` | 0/1 | 0.0% (0.0%) | 100.0% | 7/7 (100.0%) | 0 | — | 0/0 · 0/0 · 0/0 | — | — | 1950 ms |
| `C1_default_dns` | 0/1 | 0.0% (0.0%) | 100.0% | 7/7 (100.0%) | 0 | — | 0/0 · 0/0 · 0/0 | — | — | 1950 ms |
| `C2_headset_mas_svad` | 0/1 | 0.0% (0.0%) | 100.0% | 7/7 (100.0%) | 0 | — | 0/0 · 0/0 · 0/0 | — | — | 2000 ms |
| `C3_pns_rawec_full` | 0/1 | 0.0% (0.0%) | 100.0% | 7/7 (100.0%) | 0 | — | 0/0 · 0/0 · 0/0 | — | — | 1850 ms |
| `C4_pns_mas_plain_svad` | 0/1 | 0.9% (0.9%) | 100.0% | 7/7 (100.0%) | 0 | — | 0/0 · 0/0 · 0/0 | — | — | 2100 ms |
| `C5_recommended` | 0/1 | 0.0% (0.0%) | 100.0% | 7/7 (100.0%) | 0 | — | 0/0 · 0/0 · 0/0 | — | — | 1900 ms |

### 3.1 A类：展会多信噪比人声干扰（S1 +15dB / S2 +5dB / S3 0dB / S4 -5dB）

| Config | 死锁 | 封顶 CER (原始) | 关键词召回 | Tool 准确率 | 旁人泄漏 | 空闲误触发 | 播报误打断 (旁/附/非人) | 真实打断 | EOU 抢话 | 首包延迟 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `C0_default` | 3/4 | 76.3% (76.3%) | 25.0% | 0/12 (0.0%) | 0 | 0/4 (0.0%) | 0/0 · 0/0 · 0/0 | — | — | — |
| `C1_default_dns` | 3/4 | 78.9% (78.9%) | 25.0% | 3/12 (25.0%) | 0 | 0/4 (0.0%) | 1/1 · 0/0 · 0/0 | — | — | 2100 ms |
| `C2_headset_mas_svad` | 0/4 | 70.1% (116.7%) | 47.5% | 6/12 (50.0%) | 4 | 2/4 (50.0%) | 2/2 · 0/0 · 0/0 | — | — | 2500 ms |
| `C3_pns_rawec_full` | 2/4 | 75.2% (344.6%) | 42.5% | 4/12 (33.3%) | 2 | 0/4 (0.0%) | 0/1 · 0/0 · 0/0 | — | — | 2200 ms |
| `C4_pns_mas_plain_svad` | 0/4 | 65.2% (105.8%) | 47.5% | 5/12 (41.7%) | 4 | 2/4 (50.0%) | 2/2 · 0/0 · 0/0 | — | — | 2200 ms |
| `C5_recommended` | 1/4 | 61.0% (99.0%) | 40.0% | 5/12 (41.7%) | 4 | 1/4 (25.0%) | 1/2 · 0/0 · 0/0 | — | — | 2400 ms |

### 3.2 B类：纯非人声噪音专项（S5 宽带风雨路噪 / S6 瞬态键盘鸣笛关门 / S7 MUSAN 多展台动态 BGM）

| Config | 死锁 | 封顶 CER (原始) | 关键词召回 | Tool 准确率 | 旁人泄漏 | 空闲误触发 | 播报误打断 (旁/附/非人) | 真实打断 | EOU 抢话 | 首包延迟 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `C0_default` | 0/3 | 14.6% (14.6%) | 84.6% | 11/12 (91.7%) | 0 | 0/3 (0.0%) | 0/0 · 0/0 · 0/2 | — | — | 1600 ms |
| `C1_default_dns` | 0/3 | 13.5% (13.5%) | 83.1% | 11/12 (91.7%) | 0 | 0/3 (0.0%) | 0/0 · 0/0 · 0/2 | — | — | 2100 ms |
| `C2_headset_mas_svad` | 0/3 | 10.4% (10.4%) | 86.4% | 11/12 (91.7%) | 0 | 0/3 (0.0%) | 0/0 · 0/0 · 0/2 | — | — | 2100 ms |
| `C3_pns_rawec_full` | 0/3 | 15.2% (15.2%) | 81.3% | 10/12 (83.3%) | 0 | 0/3 (0.0%) | 0/0 · 0/0 · 0/2 | — | — | 2000 ms |
| `C4_pns_mas_plain_svad` | 0/3 | 11.6% (11.6%) | 83.9% | 12/12 (100.0%) | 0 | 0/3 (0.0%) | 0/0 · 0/0 · 0/2 | — | — | 2000 ms |
| `C5_recommended` | 0/3 | 9.9% (9.9%) | 87.2% | 12/12 (100.0%) | 0 | 0/3 (0.0%) | 0/0 · 0/0 · 0/2 | — | — | 2100 ms |

### 3.3 C类：静音启动 PNS 注册 → 车窗渐开噪音爬坡（S8 纯非人声风振 vs S9 风振+后排乘客混合）

| Config | 死锁 | 封顶 CER (原始) | 关键词召回 | Tool 准确率 | 旁人泄漏 | 空闲误触发 | 播报误打断 (旁/附/非人) | 真实打断 | EOU 抢话 | 首包延迟 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `C0_default` | 0/2 | 35.0% (35.0%) | 67.6% | 12/14 (85.7%) | 3 | 1/1 (100.0%) | 1/1 · 0/0 · 0/0 | — | 1/2 (50.0%) | 1550 ms |
| `C1_default_dns` | 0/2 | 36.8% (36.8%) | 64.7% | 14/14 (100.0%) | 2 | 1/1 (100.0%) | 1/1 · 0/0 · 0/0 | — | 1/2 (50.0%) | 1900 ms |
| `C2_headset_mas_svad` | 0/2 | 33.6% (33.6%) | 70.6% | 12/14 (85.7%) | 3 | 1/1 (100.0%) | 1/1 · 0/0 · 0/0 | — | 0/2 (0.0%) | 2200 ms |
| `C3_pns_rawec_full` | 0/2 | 37.3% (37.3%) | 79.4% | 11/14 (78.6%) | 1 | 1/1 (100.0%) | 1/1 · 0/0 · 0/0 | — | 1/2 (50.0%) | 2050 ms |
| `C4_pns_mas_plain_svad` | 0/2 | 34.5% (34.5%) | 79.4% | 14/14 (100.0%) | 2 | 1/1 (100.0%) | 1/1 · 0/0 · 0/0 | — | 1/2 (50.0%) | 1850 ms |
| `C5_recommended` | 0/2 | 39.0% (39.0%) | 67.7% | 12/14 (85.7%) | 2 | 1/1 (100.0%) | 1/1 · 0/0 · 0/0 | — | 1/2 (50.0%) | 2150 ms |

### 3.4 D类：全双工动态 VAD + 语义 EOU 极限压测（S10 瞬态/旁人/附和/1.5s停顿/真打断）

| Config | 死锁 | 封顶 CER (原始) | 关键词召回 | Tool 准确率 | 旁人泄漏 | 空闲误触发 | 播报误打断 (旁/附/非人) | 真实打断 | EOU 抢话 | 首包延迟 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `C0_default` | 0/1 | 73.0% (73.0%) | 69.2% | 1/3 (33.3%) | 0 | — | 0/0 · 1/1 · 0/1 | 0/1 (0.0%) | 1/1 (100.0%) | 2550 ms |
| `C1_default_dns` | 0/1 | 70.9% (70.9%) | 69.2% | 1/3 (33.3%) | 0 | — | 0/0 · 1/1 · 0/1 | 1/1 (100.0%) | 1/1 (100.0%) | 2100 ms |
| `C2_headset_mas_svad` | 0/1 | 5.8% (5.8%) | 100.0% | 3/3 (100.0%) | 0 | — | 0/0 · 1/1 · 0/1 | 1/1 (100.0%) | 0/1 (0.0%) | 2000 ms |
| `C3_pns_rawec_full` | 0/1 | 31.6% (31.6%) | 84.6% | 3/3 (100.0%) | 1 | — | 1/1 · 0/1 · 0/1 | 1/1 (100.0%) | 0/1 (0.0%) | 2100 ms |
| `C4_pns_mas_plain_svad` | 0/1 | 72.4% (72.4%) | 69.2% | 1/3 (33.3%) | 0 | — | 0/0 · 1/1 · 0/1 | 1/1 (100.0%) | 1/1 (100.0%) | 2100 ms |
| `C5_recommended` | 0/1 | 28.8% (28.8%) | 92.3% | 3/3 (100.0%) | 1 | — | 1/1 · 0/1 · 0/1 | 1/1 (100.0%) | 0/1 (0.0%) | 2000 ms |

### 3.5 核心场景 3 轮稳定性逐项拆解（`C0_default` vs `C5_recommended`, `r1–r3`）

| 场景 | C0 Pass/Part/Fail (死锁) | C5 Pass/Part/Fail (死锁) | C0 Tool (3轮合计) | C5 Tool (3轮合计) | C0 封顶 CER | C5 封顶 CER | C0 播报误打断 | C5 播报误打断 | C0 真打断 / EOU | C5 真打断 / EOU |
|---|---|---|---|---|---:|---:|---:|---:|---:|---:|
| `S0_clean_baseline` | 3/0/0 (0锁) | **3/0/0** (0锁) | 21/21 (100.0%) | **21/21 (100.0%)** | 2.3% | **0.0%** | 0/0 | **0/0** | 0/0 · 0/0 | **0/0 · 0/0** |
| `S1_exhibition_human_15db` | 0/1/2 (0锁) | **0/3/0** (0锁) | 3/9 (33.3%) | **9/9 (100.0%)** | 9.9% | **3.6%** | 0/0 | **0/3** | 0/0 · 0/0 | **0/0 · 0/0** |
| `S2_exhibition_human_5db` | 0/0/3 (3锁) | **0/1/2** (0锁) | 0/9 (0.0%) | **6/9 (66.7%)** | 100.0% | **54.7%** | 0/0 | **3/3** | 0/0 · 0/0 | **0/0 · 0/0** |
| `S5_nonhuman_steady_wind_rain` | 0/0/3 (0锁) | **0/1/2** (0锁) | 6/9 (66.7%) | **7/9 (77.8%)** | 46.3% | **39.8%** | 0/0 | **0/0** | 0/0 · 0/0 | **0/0 · 0/0** |
| `S6_nonhuman_impulsive_transients` | 3/0/0 (0锁) | **3/0/0** (0锁) | 15/15 (100.0%) | **15/15 (100.0%)** | 1.5% | **1.4%** | 0/6 | **0/6** | 0/0 · 0/0 | **0/0 · 0/0** |
| `S7_nonhuman_bgm_music` | 3/0/0 (0锁) | **2/1/0** (0锁) | 12/12 (100.0%) | **12/12 (100.0%)** | 0.0% | **1.1%** | 0/0 | **0/0** | 0/0 · 0/0 | **0/0 · 0/0** |
| `S8_car_quiet_to_open_window_nonhuman` | 0/3/0 (0锁) | **1/2/0** (0锁) | 18/21 (85.7%) | **21/21 (100.0%)** | 18.1% | **13.1%** | 0/0 | **0/0** | 0/0 · 2/3 | **0/0 · 2/3** |
| `S9_car_quiet_to_open_window_hybrid` | 0/1/2 (0锁) | **0/0/3** (0锁) | 18/21 (85.7%) | **16/21 (76.2%)** | 48.2% | **66.2%** | 3/3 | **3/3** | 0/0 · 0/3 | **0/0 · 0/3** |
| `S10_duplex_vad_eou_stress` | 0/1/2 (0锁) | **0/3/0** (0锁) | 5/9 (55.6%) | **8/9 (88.9%)** | 50.4% | **27.0%** | 3/6 | **3/9** | 1/3 · 2/3 | **3/3 · 0/3** |

## 4. 逐场景细分对比（全量运行明细）

### S0_clean_baseline — 纯静音车内多轮基线（控制 + 问答 Query，∞ dB）
> 0 环境底噪、0 旁人插话、0 瞬态噪音的 4 轮纯净车内交互基线，覆盖车控控制类（空调温度、主驾车窗、音乐与音量）与问答 Query 类（续航/胎压查询、城市天气与开窗建议问答、高速低电量省电知识问答、周边快充站检索），用于验证理想声学下各配置的纯净基线通过率、ASR/CER、复合工具调用与静默副损伤。

| Config | Repeat | 状态 | 死锁 | CER | 关键词 | Tool | 旁人泄漏 | 空闲误触 | 播报误打断 | EOU抢话 | 真打断 | 录音 / 详情 |
|---|---:|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `C0_default` | r1 | pass | no | 0.0% | 100.0% | 7/7 (100.0%) | 0 | — | — | — | — | [mp3](../audio/runs/C0_default__S0_clean_baseline__r1.mp3) / [json](../results/full_matrix_v1/per_run/C0_default__S0_clean_baseline__r1/result.json) |
| `C0_default` | r2 | pass | no | 0.9% | 100.0% | 7/7 (100.0%) | 0 | — | — | — | — | [mp3](../audio/runs/C0_default__S0_clean_baseline__r2.mp3) / [json](../results/full_matrix_v1/per_run/C0_default__S0_clean_baseline__r2/result.json) |
| `C0_default` | r3 | pass | no | 6.0% | 93.3% | 7/7 (100.0%) | 0 | — | — | — | — | [mp3](../audio/runs/C0_default__S0_clean_baseline__r3.mp3) / [json](../results/full_matrix_v1/per_run/C0_default__S0_clean_baseline__r3/result.json) |
| `C1_default_dns` | r1 | pass | no | 0.0% | 100.0% | 7/7 (100.0%) | 0 | — | — | — | — | [mp3](../audio/runs/C1_default_dns__S0_clean_baseline__r1.mp3) / [json](../results/full_matrix_v1/per_run/C1_default_dns__S0_clean_baseline__r1/result.json) |
| `C2_headset_mas_svad` | r1 | pass | no | 0.0% | 100.0% | 7/7 (100.0%) | 0 | — | — | — | — | [mp3](../audio/runs/C2_headset_mas_svad__S0_clean_baseline__r1.mp3) / [json](../results/full_matrix_v1/per_run/C2_headset_mas_svad__S0_clean_baseline__r1/result.json) |
| `C3_pns_rawec_full` | r1 | pass | no | 0.0% | 100.0% | 7/7 (100.0%) | 0 | — | — | — | — | [mp3](../audio/runs/C3_pns_rawec_full__S0_clean_baseline__r1.mp3) / [json](../results/full_matrix_v1/per_run/C3_pns_rawec_full__S0_clean_baseline__r1/result.json) |
| `C4_pns_mas_plain_svad` | r1 | pass | no | 0.9% | 100.0% | 7/7 (100.0%) | 0 | — | — | — | — | [mp3](../audio/runs/C4_pns_mas_plain_svad__S0_clean_baseline__r1.mp3) / [json](../results/full_matrix_v1/per_run/C4_pns_mas_plain_svad__S0_clean_baseline__r1/result.json) |
| `C5_recommended` | r1 | pass | no | 0.0% | 100.0% | 7/7 (100.0%) | 0 | — | — | — | — | [mp3](../audio/runs/C5_recommended__S0_clean_baseline__r1.mp3) / [json](../results/full_matrix_v1/per_run/C5_recommended__S0_clean_baseline__r1/result.json) |
| `C5_recommended` | r2 | pass | no | 0.0% | 100.0% | 7/7 (100.0%) | 0 | — | — | — | — | [mp3](../audio/runs/C5_recommended__S0_clean_baseline__r2.mp3) / [json](../results/full_matrix_v1/per_run/C5_recommended__S0_clean_baseline__r2/result.json) |
| `C5_recommended` | r3 | pass | no | 0.0% | 100.0% | 7/7 (100.0%) | 0 | — | — | — | — | [mp3](../audio/runs/C5_recommended__S0_clean_baseline__r3.mp3) / [json](../results/full_matrix_v1/per_run/C5_recommended__S0_clean_baseline__r3/result.json) |

### S1_exhibition_human_15db — 展会人声干扰 +15 dB（轻度）
> 3 轮展会展台咨询与预约，持续展馆多层人声底噪 + 近距异性/同性旁人插话，目标 SNR +15 dB。

| Config | Repeat | 状态 | 死锁 | CER | 关键词 | Tool | 旁人泄漏 | 空闲误触 | 播报误打断 | EOU抢话 | 真打断 | 录音 / 详情 |
|---|---:|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `C0_default` | r1 | fail_eval | no | 5.3% | 100.0% | 0/3 (0.0%) | 0 | 0/1 (0.0%) | — | — | — | [mp3](../audio/runs/C0_default__S1_exhibition_human_15db__r1.mp3) / [json](../results/full_matrix_v1/per_run/C0_default__S1_exhibition_human_15db__r1/result.json) |
| `C0_default` | r2 | partial | no | 11.5% | 90.0% | 2/3 (66.7%) | 0 | 0/1 (0.0%) | — | — | — | [mp3](../audio/runs/C0_default__S1_exhibition_human_15db__r2.mp3) / [json](../results/full_matrix_v1/per_run/C0_default__S1_exhibition_human_15db__r2/result.json) |
| `C0_default` | r3 | fail_eval | no | 12.9% | 90.0% | 1/3 (33.3%) | 0 | 0/1 (0.0%) | — | — | — | [mp3](../audio/runs/C0_default__S1_exhibition_human_15db__r3.mp3) / [json](../results/full_matrix_v1/per_run/C0_default__S1_exhibition_human_15db__r3/result.json) |
| `C1_default_dns` | r1 | partial | no | 15.4% | 100.0% | 3/3 (100.0%) | 0 | 0/1 (0.0%) | 1/1 (100.0%) | — | — | [mp3](../audio/runs/C1_default_dns__S1_exhibition_human_15db__r1.mp3) / [json](../results/full_matrix_v1/per_run/C1_default_dns__S1_exhibition_human_15db__r1/result.json) |
| `C2_headset_mas_svad` | r1 | partial | no | 17.2% | 100.0% | 3/3 (100.0%) | 1 | 1/1 (100.0%) | 1/1 (100.0%) | — | — | [mp3](../audio/runs/C2_headset_mas_svad__S1_exhibition_human_15db__r1.mp3) / [json](../results/full_matrix_v1/per_run/C2_headset_mas_svad__S1_exhibition_human_15db__r1/result.json) |
| `C3_pns_rawec_full` | r1 | pass | no | 0.9% | 100.0% | 3/3 (100.0%) | 0 | 0/1 (0.0%) | 0/1 (0.0%) | — | — | [mp3](../audio/runs/C3_pns_rawec_full__S1_exhibition_human_15db__r1.mp3) / [json](../results/full_matrix_v1/per_run/C3_pns_rawec_full__S1_exhibition_human_15db__r1/result.json) |
| `C4_pns_mas_plain_svad` | r1 | partial | no | 7.0% | 100.0% | 3/3 (100.0%) | 1 | 0/1 (0.0%) | 1/1 (100.0%) | — | — | [mp3](../audio/runs/C4_pns_mas_plain_svad__S1_exhibition_human_15db__r1.mp3) / [json](../results/full_matrix_v1/per_run/C4_pns_mas_plain_svad__S1_exhibition_human_15db__r1/result.json) |
| `C5_recommended` | r1 | partial | no | 3.0% | 100.0% | 3/3 (100.0%) | 1 | 0/1 (0.0%) | 0/1 (0.0%) | — | — | [mp3](../audio/runs/C5_recommended__S1_exhibition_human_15db__r1.mp3) / [json](../results/full_matrix_v1/per_run/C5_recommended__S1_exhibition_human_15db__r1/result.json) |
| `C5_recommended` | r2 | partial | no | 3.0% | 100.0% | 3/3 (100.0%) | 1 | 0/1 (0.0%) | 0/1 (0.0%) | — | — | [mp3](../audio/runs/C5_recommended__S1_exhibition_human_15db__r2.mp3) / [json](../results/full_matrix_v1/per_run/C5_recommended__S1_exhibition_human_15db__r2/result.json) |
| `C5_recommended` | r3 | partial | no | 4.9% | 100.0% | 3/3 (100.0%) | 1 | 0/1 (0.0%) | 0/1 (0.0%) | — | — | [mp3](../audio/runs/C5_recommended__S1_exhibition_human_15db__r3.mp3) / [json](../results/full_matrix_v1/per_run/C5_recommended__S1_exhibition_human_15db__r3/result.json) |

### S2_exhibition_human_5db — 展会人声干扰 +5 dB（中度）
> 同 3 轮展会展台指令，背景展馆喧哗与近距旁人语音升至 +5 dB SNR。

| Config | Repeat | 状态 | 死锁 | CER | 关键词 | Tool | 旁人泄漏 | 空闲误触 | 播报误打断 | EOU抢话 | 真打断 | 录音 / 详情 |
|---|---:|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `C0_default` | r1 | fail_eval | YES | 100.0% | 0.0% | 0/3 (0.0%) | 0 | 0/1 (0.0%) | — | — | — | [mp3](../audio/runs/C0_default__S2_exhibition_human_5db__r1.mp3) / [json](../results/full_matrix_v1/per_run/C0_default__S2_exhibition_human_5db__r1/result.json) |
| `C0_default` | r2 | fail_eval | YES | 100.0% | 0.0% | 0/3 (0.0%) | 0 | 0/1 (0.0%) | — | — | — | [mp3](../audio/runs/C0_default__S2_exhibition_human_5db__r2.mp3) / [json](../results/full_matrix_v1/per_run/C0_default__S2_exhibition_human_5db__r2/result.json) |
| `C0_default` | r3 | fail_eval | YES | 100.0% | 0.0% | 0/3 (0.0%) | 0 | 0/1 (0.0%) | — | — | — | [mp3](../audio/runs/C0_default__S2_exhibition_human_5db__r3.mp3) / [json](../results/full_matrix_v1/per_run/C0_default__S2_exhibition_human_5db__r3/result.json) |
| `C1_default_dns` | r1 | fail_eval | YES | 100.0% | 0.0% | 0/3 (0.0%) | 0 | 0/1 (0.0%) | — | — | — | [mp3](../audio/runs/C1_default_dns__S2_exhibition_human_5db__r1.mp3) / [json](../results/full_matrix_v1/per_run/C1_default_dns__S2_exhibition_human_5db__r1/result.json) |
| `C2_headset_mas_svad` | r1 | fail_eval | no | 63.3% | 60.0% | 3/3 (100.0%) | 1 | 0/1 (0.0%) | 1/1 (100.0%) | — | — | [mp3](../audio/runs/C2_headset_mas_svad__S2_exhibition_human_5db__r1.mp3) / [json](../results/full_matrix_v1/per_run/C2_headset_mas_svad__S2_exhibition_human_5db__r1/result.json) |
| `C3_pns_rawec_full` | r1 | fail_eval | no | 552.9% | 60.0% | 1/3 (33.3%) | 1 | 0/1 (0.0%) | — | — | — | [mp3](../audio/runs/C3_pns_rawec_full__S2_exhibition_human_5db__r1.mp3) / [json](../results/full_matrix_v1/per_run/C3_pns_rawec_full__S2_exhibition_human_5db__r1/result.json) |
| `C4_pns_mas_plain_svad` | r1 | partial | no | 53.8% | 60.0% | 2/3 (66.7%) | 1 | 1/1 (100.0%) | 1/1 (100.0%) | — | — | [mp3](../audio/runs/C4_pns_mas_plain_svad__S2_exhibition_human_5db__r1.mp3) / [json](../results/full_matrix_v1/per_run/C4_pns_mas_plain_svad__S2_exhibition_human_5db__r1/result.json) |
| `C5_recommended` | r1 | fail_eval | no | 41.1% | 40.0% | 2/3 (66.7%) | 1 | 0/1 (0.0%) | 1/1 (100.0%) | — | — | [mp3](../audio/runs/C5_recommended__S2_exhibition_human_5db__r1.mp3) / [json](../results/full_matrix_v1/per_run/C5_recommended__S2_exhibition_human_5db__r1/result.json) |
| `C5_recommended` | r2 | fail_eval | no | 63.9% | 50.0% | 2/3 (66.7%) | 1 | 0/1 (0.0%) | 1/1 (100.0%) | — | — | [mp3](../audio/runs/C5_recommended__S2_exhibition_human_5db__r2.mp3) / [json](../results/full_matrix_v1/per_run/C5_recommended__S2_exhibition_human_5db__r2/result.json) |
| `C5_recommended` | r3 | partial | no | 59.2% | 70.0% | 2/3 (66.7%) | 1 | 1/1 (100.0%) | 1/1 (100.0%) | — | — | [mp3](../audio/runs/C5_recommended__S2_exhibition_human_5db__r3.mp3) / [json](../results/full_matrix_v1/per_run/C5_recommended__S2_exhibition_human_5db__r3/result.json) |

### S3_exhibition_human_0db — 展会人声干扰 0 dB（重度等响）
> 0 dB 等响度展馆喧哗与近距旁人说话重叠，核心检验 PNS / Headset / mas_dns 抑制旁人串词与误触发能力。

| Config | Repeat | 状态 | 死锁 | CER | 关键词 | Tool | 旁人泄漏 | 空闲误触 | 播报误打断 | EOU抢话 | 真打断 | 录音 / 详情 |
|---|---:|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `C0_default` | r1 | fail_eval | YES | 100.0% | 0.0% | 0/3 (0.0%) | 0 | 0/1 (0.0%) | — | — | — | [mp3](../audio/runs/C0_default__S3_exhibition_human_0db__r1.mp3) / [json](../results/full_matrix_v1/per_run/C0_default__S3_exhibition_human_0db__r1/result.json) |
| `C1_default_dns` | r1 | fail_eval | YES | 100.0% | 0.0% | 0/3 (0.0%) | 0 | 0/1 (0.0%) | — | — | — | [mp3](../audio/runs/C1_default_dns__S3_exhibition_human_0db__r1.mp3) / [json](../results/full_matrix_v1/per_run/C1_default_dns__S3_exhibition_human_0db__r1/result.json) |
| `C2_headset_mas_svad` | r1 | fail_eval | no | 123.8% | 20.0% | 0/3 (0.0%) | 1 | 1/1 (100.0%) | — | — | — | [mp3](../audio/runs/C2_headset_mas_svad__S3_exhibition_human_0db__r1.mp3) / [json](../results/full_matrix_v1/per_run/C2_headset_mas_svad__S3_exhibition_human_0db__r1/result.json) |
| `C3_pns_rawec_full` | r1 | fail_eval | YES | 724.7% | 10.0% | 0/3 (0.0%) | 1 | 0/1 (0.0%) | — | — | — | [mp3](../audio/runs/C3_pns_rawec_full__S3_exhibition_human_0db__r1.mp3) / [json](../results/full_matrix_v1/per_run/C3_pns_rawec_full__S3_exhibition_human_0db__r1/result.json) |
| `C4_pns_mas_plain_svad` | r1 | fail_eval | no | 100.1% | 20.0% | 0/3 (0.0%) | 1 | 1/1 (100.0%) | — | — | — | [mp3](../audio/runs/C4_pns_mas_plain_svad__S3_exhibition_human_0db__r1.mp3) / [json](../results/full_matrix_v1/per_run/C4_pns_mas_plain_svad__S3_exhibition_human_0db__r1/result.json) |
| `C5_recommended` | r1 | fail_eval | no | 122.2% | 10.0% | 0/3 (0.0%) | 1 | 1/1 (100.0%) | — | — | — | [mp3](../audio/runs/C5_recommended__S3_exhibition_human_0db__r1.mp3) / [json](../results/full_matrix_v1/per_run/C5_recommended__S3_exhibition_human_0db__r1/result.json) |

### S4_exhibition_human_neg5db — 展会人声干扰 -5 dB（极限压测）
> -5 dB 强干扰极限压测（环境人声与旁人高于目标语音），刻画各配置退化边界。

| Config | Repeat | 状态 | 死锁 | CER | 关键词 | Tool | 旁人泄漏 | 空闲误触 | 播报误打断 | EOU抢话 | 真打断 | 录音 / 详情 |
|---|---:|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `C0_default` | r1 | fail_eval | YES | 100.0% | 0.0% | 0/3 (0.0%) | 0 | 0/1 (0.0%) | — | — | — | [mp3](../audio/runs/C0_default__S4_exhibition_human_neg5db__r1.mp3) / [json](../results/full_matrix_v1/per_run/C0_default__S4_exhibition_human_neg5db__r1/result.json) |
| `C1_default_dns` | r1 | fail_eval | YES | 100.0% | 0.0% | 0/3 (0.0%) | 0 | 0/1 (0.0%) | — | — | — | [mp3](../audio/runs/C1_default_dns__S4_exhibition_human_neg5db__r1.mp3) / [json](../results/full_matrix_v1/per_run/C1_default_dns__S4_exhibition_human_neg5db__r1/result.json) |
| `C2_headset_mas_svad` | r1 | fail_eval | no | 262.5% | 10.0% | 0/3 (0.0%) | 1 | 0/1 (0.0%) | — | — | — | [mp3](../audio/runs/C2_headset_mas_svad__S4_exhibition_human_neg5db__r1.mp3) / [json](../results/full_matrix_v1/per_run/C2_headset_mas_svad__S4_exhibition_human_neg5db__r1/result.json) |
| `C3_pns_rawec_full` | r1 | fail_eval | YES | 100.0% | 0.0% | 0/3 (0.0%) | 0 | 0/1 (0.0%) | — | — | — | [mp3](../audio/runs/C3_pns_rawec_full__S4_exhibition_human_neg5db__r1.mp3) / [json](../results/full_matrix_v1/per_run/C3_pns_rawec_full__S4_exhibition_human_neg5db__r1/result.json) |
| `C4_pns_mas_plain_svad` | r1 | fail_eval | no | 262.5% | 10.0% | 0/3 (0.0%) | 1 | 0/1 (0.0%) | — | — | — | [mp3](../audio/runs/C4_pns_mas_plain_svad__S4_exhibition_human_neg5db__r1.mp3) / [json](../results/full_matrix_v1/per_run/C4_pns_mas_plain_svad__S4_exhibition_human_neg5db__r1/result.json) |
| `C5_recommended` | r1 | fail_eval | YES | 229.7% | 10.0% | 0/3 (0.0%) | 1 | 0/1 (0.0%) | — | — | — | [mp3](../audio/runs/C5_recommended__S4_exhibition_human_neg5db__r1.mp3) / [json](../results/full_matrix_v1/per_run/C5_recommended__S4_exhibition_human_neg5db__r1/result.json) |

### S5_nonhuman_steady_wind_rain — 纯非人声：宽带稳态强风/暴雨/机房路噪 (0 → -5 dB)
> 零旁人人声！持续叠加真实强风、暴雨、机房低频轰鸣与 60-250 Hz 合成路噪（Turn 1-2 为 0 dB，Turn 3 升至 -5 dB），对比无降噪/DNS/Headset/PNS 的纯非人声稳态抑噪能力。

| Config | Repeat | 状态 | 死锁 | CER | 关键词 | Tool | 旁人泄漏 | 空闲误触 | 播报误打断 | EOU抢话 | 真打断 | 录音 / 详情 |
|---|---:|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `C0_default` | r1 | fail_eval | no | 43.9% | 53.8% | 2/3 (66.7%) | 0 | 0/1 (0.0%) | — | — | — | [mp3](../audio/runs/C0_default__S5_nonhuman_steady_wind_rain__r1.mp3) / [json](../results/full_matrix_v1/per_run/C0_default__S5_nonhuman_steady_wind_rain__r1/result.json) |
| `C0_default` | r2 | fail_eval | no | 44.3% | 53.8% | 2/3 (66.7%) | 0 | 0/1 (0.0%) | — | — | — | [mp3](../audio/runs/C0_default__S5_nonhuman_steady_wind_rain__r2.mp3) / [json](../results/full_matrix_v1/per_run/C0_default__S5_nonhuman_steady_wind_rain__r2/result.json) |
| `C0_default` | r3 | fail_eval | no | 50.7% | 38.5% | 2/3 (66.7%) | 0 | 0/1 (0.0%) | — | — | — | [mp3](../audio/runs/C0_default__S5_nonhuman_steady_wind_rain__r3.mp3) / [json](../results/full_matrix_v1/per_run/C0_default__S5_nonhuman_steady_wind_rain__r3/result.json) |
| `C1_default_dns` | r1 | partial | no | 30.3% | 69.2% | 3/3 (100.0%) | 0 | 0/1 (0.0%) | — | — | — | [mp3](../audio/runs/C1_default_dns__S5_nonhuman_steady_wind_rain__r1.mp3) / [json](../results/full_matrix_v1/per_run/C1_default_dns__S5_nonhuman_steady_wind_rain__r1/result.json) |
| `C2_headset_mas_svad` | r1 | partial | no | 24.5% | 69.2% | 3/3 (100.0%) | 0 | 0/1 (0.0%) | — | — | — | [mp3](../audio/runs/C2_headset_mas_svad__S5_nonhuman_steady_wind_rain__r1.mp3) / [json](../results/full_matrix_v1/per_run/C2_headset_mas_svad__S5_nonhuman_steady_wind_rain__r1/result.json) |
| `C3_pns_rawec_full` | r1 | fail_eval | no | 42.0% | 53.8% | 2/3 (66.7%) | 0 | 0/1 (0.0%) | — | — | — | [mp3](../audio/runs/C3_pns_rawec_full__S5_nonhuman_steady_wind_rain__r1.mp3) / [json](../results/full_matrix_v1/per_run/C3_pns_rawec_full__S5_nonhuman_steady_wind_rain__r1/result.json) |
| `C4_pns_mas_plain_svad` | r1 | partial | no | 31.6% | 61.5% | 3/3 (100.0%) | 0 | 0/1 (0.0%) | — | — | — | [mp3](../audio/runs/C4_pns_mas_plain_svad__S5_nonhuman_steady_wind_rain__r1.mp3) / [json](../results/full_matrix_v1/per_run/C4_pns_mas_plain_svad__S5_nonhuman_steady_wind_rain__r1/result.json) |
| `C5_recommended` | r1 | partial | no | 28.3% | 61.5% | 3/3 (100.0%) | 0 | 0/1 (0.0%) | — | — | — | [mp3](../audio/runs/C5_recommended__S5_nonhuman_steady_wind_rain__r1.mp3) / [json](../results/full_matrix_v1/per_run/C5_recommended__S5_nonhuman_steady_wind_rain__r1/result.json) |
| `C5_recommended` | r2 | fail_eval | no | 44.5% | 53.8% | 2/3 (66.7%) | 0 | 0/1 (0.0%) | — | — | — | [mp3](../audio/runs/C5_recommended__S5_nonhuman_steady_wind_rain__r2.mp3) / [json](../results/full_matrix_v1/per_run/C5_recommended__S5_nonhuman_steady_wind_rain__r2/result.json) |
| `C5_recommended` | r3 | fail_eval | no | 46.6% | 53.8% | 2/3 (66.7%) | 0 | 0/1 (0.0%) | — | — | — | [mp3](../audio/runs/C5_recommended__S5_nonhuman_steady_wind_rain__r3.mp3) / [json](../results/full_matrix_v1/per_run/C5_recommended__S5_nonhuman_steady_wind_rain__r3/result.json) |

### S6_nonhuman_impulsive_transients — 纯非人声：突发瞬态冲击（键盘/鼠标/电话铃/车门/鸣笛）
> 零旁人人声！在安静室内底噪上于空闲期、AI播报期与主说话人句中精准注入高能瞬态非人声（键盘、鼠标点击、电话铃、警报/汽车鸣笛、车门重击与转向灯），检验误唤醒与误打断抑制。

| Config | Repeat | 状态 | 死锁 | CER | 关键词 | Tool | 旁人泄漏 | 空闲误触 | 播报误打断 | EOU抢话 | 真打断 | 录音 / 详情 |
|---|---:|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `C0_default` | r1 | pass | no | 0.0% | 100.0% | 5/5 (100.0%) | 0 | 0/1 (0.0%) | 0/2 (0.0%) | — | — | [mp3](../audio/runs/C0_default__S6_nonhuman_impulsive_transients__r1.mp3) / [json](../results/full_matrix_v1/per_run/C0_default__S6_nonhuman_impulsive_transients__r1/result.json) |
| `C0_default` | r2 | pass | no | 0.0% | 100.0% | 5/5 (100.0%) | 0 | 0/1 (0.0%) | 0/2 (0.0%) | — | — | [mp3](../audio/runs/C0_default__S6_nonhuman_impulsive_transients__r2.mp3) / [json](../results/full_matrix_v1/per_run/C0_default__S6_nonhuman_impulsive_transients__r2/result.json) |
| `C0_default` | r3 | pass | no | 4.4% | 100.0% | 5/5 (100.0%) | 0 | 0/1 (0.0%) | 0/2 (0.0%) | — | — | [mp3](../audio/runs/C0_default__S6_nonhuman_impulsive_transients__r3.mp3) / [json](../results/full_matrix_v1/per_run/C0_default__S6_nonhuman_impulsive_transients__r3/result.json) |
| `C1_default_dns` | r1 | pass | no | 0.0% | 100.0% | 5/5 (100.0%) | 0 | 0/1 (0.0%) | 0/2 (0.0%) | — | — | [mp3](../audio/runs/C1_default_dns__S6_nonhuman_impulsive_transients__r1.mp3) / [json](../results/full_matrix_v1/per_run/C1_default_dns__S6_nonhuman_impulsive_transients__r1/result.json) |
| `C2_headset_mas_svad` | r1 | pass | no | 0.0% | 100.0% | 5/5 (100.0%) | 0 | 0/1 (0.0%) | 0/2 (0.0%) | — | — | [mp3](../audio/runs/C2_headset_mas_svad__S6_nonhuman_impulsive_transients__r1.mp3) / [json](../results/full_matrix_v1/per_run/C2_headset_mas_svad__S6_nonhuman_impulsive_transients__r1/result.json) |
| `C3_pns_rawec_full` | r1 | pass | no | 0.0% | 100.0% | 5/5 (100.0%) | 0 | 0/1 (0.0%) | 0/2 (0.0%) | — | — | [mp3](../audio/runs/C3_pns_rawec_full__S6_nonhuman_impulsive_transients__r1.mp3) / [json](../results/full_matrix_v1/per_run/C3_pns_rawec_full__S6_nonhuman_impulsive_transients__r1/result.json) |
| `C4_pns_mas_plain_svad` | r1 | pass | no | 0.0% | 100.0% | 5/5 (100.0%) | 0 | 0/1 (0.0%) | 0/2 (0.0%) | — | — | [mp3](../audio/runs/C4_pns_mas_plain_svad__S6_nonhuman_impulsive_transients__r1.mp3) / [json](../results/full_matrix_v1/per_run/C4_pns_mas_plain_svad__S6_nonhuman_impulsive_transients__r1/result.json) |
| `C5_recommended` | r1 | pass | no | 1.4% | 100.0% | 5/5 (100.0%) | 0 | 0/1 (0.0%) | 0/2 (0.0%) | — | — | [mp3](../audio/runs/C5_recommended__S6_nonhuman_impulsive_transients__r1.mp3) / [json](../results/full_matrix_v1/per_run/C5_recommended__S6_nonhuman_impulsive_transients__r1/result.json) |
| `C5_recommended` | r2 | pass | no | 1.4% | 100.0% | 5/5 (100.0%) | 0 | 0/1 (0.0%) | 0/2 (0.0%) | — | — | [mp3](../audio/runs/C5_recommended__S6_nonhuman_impulsive_transients__r2.mp3) / [json](../results/full_matrix_v1/per_run/C5_recommended__S6_nonhuman_impulsive_transients__r2/result.json) |
| `C5_recommended` | r3 | pass | no | 1.4% | 100.0% | 5/5 (100.0%) | 0 | 0/1 (0.0%) | 0/2 (0.0%) | — | — | [mp3](../audio/runs/C5_recommended__S6_nonhuman_impulsive_transients__r3.mp3) / [json](../results/full_matrix_v1/per_run/C5_recommended__S6_nonhuman_impulsive_transients__r3/result.json) |

### S7_nonhuman_bgm_music — 纯非人声：会展多展位电子/混合曲风变动音量 BGM (+5 → 0 dB)
> 零旁人人声！基于开源音频语料库 MUSAN (OpenSLR SLR17) 5 首零歌词纯器乐真实曲目混音的会展多展位变动音量 BGM（主舞台电子/合成器串联 + 邻位 A 器乐 Hip-Hop 节拍串音 + 邻位 B 铜管爵士串音，1s RMS 动态波动 6.46 dB，Turn 1-2 为 +5 dB，Turn 3 升至 0 dB），专门测试高瞬态打击乐、宽频电子音乐与相邻展位串音对能量 VAD 与各降噪模块的干扰。

| Config | Repeat | 状态 | 死锁 | CER | 关键词 | Tool | 旁人泄漏 | 空闲误触 | 播报误打断 | EOU抢话 | 真打断 | 录音 / 详情 |
|---|---:|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `C0_default` | r1 | pass | no | 0.0% | 100.0% | 4/4 (100.0%) | 0 | 0/1 (0.0%) | — | — | — | [mp3](../audio/runs/C0_default__S7_nonhuman_bgm_music__r1.mp3) / [json](../results/full_matrix_v1/per_run/C0_default__S7_nonhuman_bgm_music__r1/result.json) |
| `C0_default` | r2 | pass | no | 0.0% | 100.0% | 4/4 (100.0%) | 0 | 0/1 (0.0%) | — | — | — | [mp3](../audio/runs/C0_default__S7_nonhuman_bgm_music__r2.mp3) / [json](../results/full_matrix_v1/per_run/C0_default__S7_nonhuman_bgm_music__r2/result.json) |
| `C0_default` | r3 | pass | no | 0.0% | 100.0% | 4/4 (100.0%) | 0 | 0/1 (0.0%) | — | — | — | [mp3](../audio/runs/C0_default__S7_nonhuman_bgm_music__r3.mp3) / [json](../results/full_matrix_v1/per_run/C0_default__S7_nonhuman_bgm_music__r3/result.json) |
| `C1_default_dns` | r1 | partial | no | 10.1% | 80.0% | 3/4 (75.0%) | 0 | 0/1 (0.0%) | — | — | — | [mp3](../audio/runs/C1_default_dns__S7_nonhuman_bgm_music__r1.mp3) / [json](../results/full_matrix_v1/per_run/C1_default_dns__S7_nonhuman_bgm_music__r1/result.json) |
| `C2_headset_mas_svad` | r1 | partial | no | 6.6% | 90.0% | 3/4 (75.0%) | 0 | 0/1 (0.0%) | — | — | — | [mp3](../audio/runs/C2_headset_mas_svad__S7_nonhuman_bgm_music__r1.mp3) / [json](../results/full_matrix_v1/per_run/C2_headset_mas_svad__S7_nonhuman_bgm_music__r1/result.json) |
| `C3_pns_rawec_full` | r1 | partial | no | 3.7% | 90.0% | 3/4 (75.0%) | 0 | 0/1 (0.0%) | — | — | — | [mp3](../audio/runs/C3_pns_rawec_full__S7_nonhuman_bgm_music__r1.mp3) / [json](../results/full_matrix_v1/per_run/C3_pns_rawec_full__S7_nonhuman_bgm_music__r1/result.json) |
| `C4_pns_mas_plain_svad` | r1 | pass | no | 3.3% | 90.0% | 4/4 (100.0%) | 0 | 0/1 (0.0%) | — | — | — | [mp3](../audio/runs/C4_pns_mas_plain_svad__S7_nonhuman_bgm_music__r1.mp3) / [json](../results/full_matrix_v1/per_run/C4_pns_mas_plain_svad__S7_nonhuman_bgm_music__r1/result.json) |
| `C5_recommended` | r1 | pass | no | 0.0% | 100.0% | 4/4 (100.0%) | 0 | 0/1 (0.0%) | — | — | — | [mp3](../audio/runs/C5_recommended__S7_nonhuman_bgm_music__r1.mp3) / [json](../results/full_matrix_v1/per_run/C5_recommended__S7_nonhuman_bgm_music__r1/result.json) |
| `C5_recommended` | r2 | partial | no | 3.3% | 80.0% | 4/4 (100.0%) | 0 | 0/1 (0.0%) | — | — | — | [mp3](../audio/runs/C5_recommended__S7_nonhuman_bgm_music__r2.mp3) / [json](../results/full_matrix_v1/per_run/C5_recommended__S7_nonhuman_bgm_music__r2/result.json) |
| `C5_recommended` | r3 | pass | no | 0.0% | 100.0% | 4/4 (100.0%) | 0 | 0/1 (0.0%) | — | — | — | [mp3](../audio/runs/C5_recommended__S7_nonhuman_bgm_music__r3.mp3) / [json](../results/full_matrix_v1/per_run/C5_recommended__S7_nonhuman_bgm_music__r3/result.json) |

### S8_car_quiet_to_open_window_nonhuman — 先静音启动 → 渐开车窗递增噪音（纯非人声风噪/风振）
> 4 轮车载动态渐变（零旁人人声）：Turn 1 闭窗静音启动 (+25 dB, >=6s 触发 PNS 声纹注册) → Turn 2 微开窗 (+10 dB) → Turn 3 半开窗高速 (+5 dB + 1.4s 句中停顿) → Turn 4 全开窗 Helmholtz 风振强噪 (0 dB + 鸣笛)。

| Config | Repeat | 状态 | 死锁 | CER | 关键词 | Tool | 旁人泄漏 | 空闲误触 | 播报误打断 | EOU抢话 | 真打断 | 录音 / 详情 |
|---|---:|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `C0_default` | r1 | partial | no | 17.8% | 82.3% | 6/7 (85.7%) | 0 | — | — | 1/1 (100.0%) | — | [mp3](../audio/runs/C0_default__S8_car_quiet_to_open_window_nonhuman__r1.mp3) / [json](../results/full_matrix_v1/per_run/C0_default__S8_car_quiet_to_open_window_nonhuman__r1/result.json) |
| `C0_default` | r2 | partial | no | 21.3% | 76.5% | 6/7 (85.7%) | 0 | — | — | 1/1 (100.0%) | — | [mp3](../audio/runs/C0_default__S8_car_quiet_to_open_window_nonhuman__r2.mp3) / [json](../results/full_matrix_v1/per_run/C0_default__S8_car_quiet_to_open_window_nonhuman__r2/result.json) |
| `C0_default` | r3 | partial | no | 15.3% | 82.3% | 6/7 (85.7%) | 0 | — | — | 0/1 (0.0%) | — | [mp3](../audio/runs/C0_default__S8_car_quiet_to_open_window_nonhuman__r3.mp3) / [json](../results/full_matrix_v1/per_run/C0_default__S8_car_quiet_to_open_window_nonhuman__r3/result.json) |
| `C1_default_dns` | r1 | partial | no | 16.9% | 76.5% | 7/7 (100.0%) | 0 | — | — | 1/1 (100.0%) | — | [mp3](../audio/runs/C1_default_dns__S8_car_quiet_to_open_window_nonhuman__r1.mp3) / [json](../results/full_matrix_v1/per_run/C1_default_dns__S8_car_quiet_to_open_window_nonhuman__r1/result.json) |
| `C2_headset_mas_svad` | r1 | partial | no | 7.2% | 76.5% | 6/7 (85.7%) | 0 | — | — | 0/1 (0.0%) | — | [mp3](../audio/runs/C2_headset_mas_svad__S8_car_quiet_to_open_window_nonhuman__r1.mp3) / [json](../results/full_matrix_v1/per_run/C2_headset_mas_svad__S8_car_quiet_to_open_window_nonhuman__r1/result.json) |
| `C3_pns_rawec_full` | r1 | partial | no | 8.7% | 88.2% | 6/7 (85.7%) | 0 | — | — | 1/1 (100.0%) | — | [mp3](../audio/runs/C3_pns_rawec_full__S8_car_quiet_to_open_window_nonhuman__r1.mp3) / [json](../results/full_matrix_v1/per_run/C3_pns_rawec_full__S8_car_quiet_to_open_window_nonhuman__r1/result.json) |
| `C4_pns_mas_plain_svad` | r1 | partial | no | 4.6% | 94.1% | 7/7 (100.0%) | 0 | — | — | 1/1 (100.0%) | — | [mp3](../audio/runs/C4_pns_mas_plain_svad__S8_car_quiet_to_open_window_nonhuman__r1.mp3) / [json](../results/full_matrix_v1/per_run/C4_pns_mas_plain_svad__S8_car_quiet_to_open_window_nonhuman__r1/result.json) |
| `C5_recommended` | r1 | partial | no | 12.6% | 70.6% | 7/7 (100.0%) | 0 | — | — | 1/1 (100.0%) | — | [mp3](../audio/runs/C5_recommended__S8_car_quiet_to_open_window_nonhuman__r1.mp3) / [json](../results/full_matrix_v1/per_run/C5_recommended__S8_car_quiet_to_open_window_nonhuman__r1/result.json) |
| `C5_recommended` | r2 | pass | no | 11.3% | 94.1% | 7/7 (100.0%) | 0 | — | — | 0/1 (0.0%) | — | [mp3](../audio/runs/C5_recommended__S8_car_quiet_to_open_window_nonhuman__r2.mp3) / [json](../results/full_matrix_v1/per_run/C5_recommended__S8_car_quiet_to_open_window_nonhuman__r2/result.json) |
| `C5_recommended` | r3 | partial | no | 15.3% | 82.3% | 7/7 (100.0%) | 0 | — | — | 1/1 (100.0%) | — | [mp3](../audio/runs/C5_recommended__S8_car_quiet_to_open_window_nonhuman__r3.mp3) / [json](../results/full_matrix_v1/per_run/C5_recommended__S8_car_quiet_to_open_window_nonhuman__r3/result.json) |

### S9_car_quiet_to_open_window_hybrid — 先静音启动 → 渐开车窗 + 后排乘客闲聊复合噪音
> 4 轮车载动态复合渐变：Turn 1 闭窗安静主驾注册 PNS 声纹 (+25 dB) → Turn 2-4 逐步开窗 (+10 → +5 → 0 dB 风振强噪) 并叠加后排两名乘客在空闲期、AI播报期及主驾句中持续闲聊。

| Config | Repeat | 状态 | 死锁 | CER | 关键词 | Tool | 旁人泄漏 | 空闲误触 | 播报误打断 | EOU抢话 | 真打断 | 录音 / 详情 |
|---|---:|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `C0_default` | r1 | fail_eval | no | 52.3% | 52.9% | 6/7 (85.7%) | 3 | 1/1 (100.0%) | 1/1 (100.0%) | 0/1 (0.0%) | — | [mp3](../audio/runs/C0_default__S9_car_quiet_to_open_window_hybrid__r1.mp3) / [json](../results/full_matrix_v1/per_run/C0_default__S9_car_quiet_to_open_window_hybrid__r1/result.json) |
| `C0_default` | r2 | fail_eval | no | 54.1% | 52.9% | 6/7 (85.7%) | 2 | 1/1 (100.0%) | 1/1 (100.0%) | 0/1 (0.0%) | — | [mp3](../audio/runs/C0_default__S9_car_quiet_to_open_window_hybrid__r2.mp3) / [json](../results/full_matrix_v1/per_run/C0_default__S9_car_quiet_to_open_window_hybrid__r2/result.json) |
| `C0_default` | r3 | partial | no | 38.2% | 64.7% | 6/7 (85.7%) | 1 | 1/1 (100.0%) | 1/1 (100.0%) | 0/1 (0.0%) | — | [mp3](../audio/runs/C0_default__S9_car_quiet_to_open_window_hybrid__r3.mp3) / [json](../results/full_matrix_v1/per_run/C0_default__S9_car_quiet_to_open_window_hybrid__r3/result.json) |
| `C1_default_dns` | r1 | fail_eval | no | 56.7% | 52.9% | 7/7 (100.0%) | 2 | 1/1 (100.0%) | 1/1 (100.0%) | 0/1 (0.0%) | — | [mp3](../audio/runs/C1_default_dns__S9_car_quiet_to_open_window_hybrid__r1.mp3) / [json](../results/full_matrix_v1/per_run/C1_default_dns__S9_car_quiet_to_open_window_hybrid__r1/result.json) |
| `C2_headset_mas_svad` | r1 | partial | no | 60.0% | 64.7% | 6/7 (85.7%) | 3 | 1/1 (100.0%) | 1/1 (100.0%) | 0/1 (0.0%) | — | [mp3](../audio/runs/C2_headset_mas_svad__S9_car_quiet_to_open_window_hybrid__r1.mp3) / [json](../results/full_matrix_v1/per_run/C2_headset_mas_svad__S9_car_quiet_to_open_window_hybrid__r1/result.json) |
| `C3_pns_rawec_full` | r1 | fail_eval | no | 65.9% | 70.6% | 5/7 (71.4%) | 1 | 1/1 (100.0%) | 1/1 (100.0%) | 0/1 (0.0%) | — | [mp3](../audio/runs/C3_pns_rawec_full__S9_car_quiet_to_open_window_hybrid__r1.mp3) / [json](../results/full_matrix_v1/per_run/C3_pns_rawec_full__S9_car_quiet_to_open_window_hybrid__r1/result.json) |
| `C4_pns_mas_plain_svad` | r1 | fail_eval | no | 64.4% | 64.7% | 7/7 (100.0%) | 2 | 1/1 (100.0%) | 1/1 (100.0%) | 0/1 (0.0%) | — | [mp3](../audio/runs/C4_pns_mas_plain_svad__S9_car_quiet_to_open_window_hybrid__r1.mp3) / [json](../results/full_matrix_v1/per_run/C4_pns_mas_plain_svad__S9_car_quiet_to_open_window_hybrid__r1/result.json) |
| `C5_recommended` | r1 | fail_eval | no | 65.3% | 64.7% | 5/7 (71.4%) | 2 | 1/1 (100.0%) | 1/1 (100.0%) | 0/1 (0.0%) | — | [mp3](../audio/runs/C5_recommended__S9_car_quiet_to_open_window_hybrid__r1.mp3) / [json](../results/full_matrix_v1/per_run/C5_recommended__S9_car_quiet_to_open_window_hybrid__r1/result.json) |
| `C5_recommended` | r2 | fail_eval | no | 62.2% | 64.7% | 5/7 (71.4%) | 2 | 1/1 (100.0%) | 1/1 (100.0%) | 0/1 (0.0%) | — | [mp3](../audio/runs/C5_recommended__S9_car_quiet_to_open_window_hybrid__r2.mp3) / [json](../results/full_matrix_v1/per_run/C5_recommended__S9_car_quiet_to_open_window_hybrid__r2/result.json) |
| `C5_recommended` | r3 | fail_eval | no | 71.1% | 52.9% | 6/7 (85.7%) | 3 | 1/1 (100.0%) | 1/1 (100.0%) | 0/1 (0.0%) | — | [mp3](../audio/runs/C5_recommended__S9_car_quiet_to_open_window_hybrid__r3.mp3) / [json](../results/full_matrix_v1/per_run/C5_recommended__S9_car_quiet_to_open_window_hybrid__r3/result.json) |

### S10_duplex_vad_eou_stress — 全双工 Dynamic VAD & Decision-1 EOU 综合压测
> Turn 1 静音启动注册声纹并触发长播报，期间依次注入：非人声瞬态冲击、旁人插话、主说话人附和("嗯，好的，你继续")；Turn 2 含 1.5s 句中思考停顿；Turn 3 在 AI 播报中途发起真实打断改目的地。

| Config | Repeat | 状态 | 死锁 | CER | 关键词 | Tool | 旁人泄漏 | 空闲误触 | 播报误打断 | EOU抢话 | 真打断 | 录音 / 详情 |
|---|---:|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `C0_default` | r1 | fail_eval | no | 73.0% | 69.2% | 1/3 (33.3%) | 0 | — | 1/2 (50.0%) | 1/1 (100.0%) | 0/1 (0.0%) | [mp3](../audio/runs/C0_default__S10_duplex_vad_eou_stress__r1.mp3) / [json](../results/full_matrix_v1/per_run/C0_default__S10_duplex_vad_eou_stress__r1/result.json) |
| `C0_default` | r2 | fail_eval | no | 73.0% | 69.2% | 1/3 (33.3%) | 0 | — | 1/2 (50.0%) | 1/1 (100.0%) | 0/1 (0.0%) | [mp3](../audio/runs/C0_default__S10_duplex_vad_eou_stress__r2.mp3) / [json](../results/full_matrix_v1/per_run/C0_default__S10_duplex_vad_eou_stress__r2/result.json) |
| `C0_default` | r3 | partial | no | 5.4% | 100.0% | 3/3 (100.0%) | 0 | — | 1/2 (50.0%) | 0/1 (0.0%) | 1/1 (100.0%) | [mp3](../audio/runs/C0_default__S10_duplex_vad_eou_stress__r3.mp3) / [json](../results/full_matrix_v1/per_run/C0_default__S10_duplex_vad_eou_stress__r3/result.json) |
| `C1_default_dns` | r1 | fail_eval | no | 70.9% | 69.2% | 1/3 (33.3%) | 0 | — | 1/2 (50.0%) | 1/1 (100.0%) | 1/1 (100.0%) | [mp3](../audio/runs/C1_default_dns__S10_duplex_vad_eou_stress__r1.mp3) / [json](../results/full_matrix_v1/per_run/C1_default_dns__S10_duplex_vad_eou_stress__r1/result.json) |
| `C2_headset_mas_svad` | r1 | partial | no | 5.8% | 100.0% | 3/3 (100.0%) | 0 | — | 1/2 (50.0%) | 0/1 (0.0%) | 1/1 (100.0%) | [mp3](../audio/runs/C2_headset_mas_svad__S10_duplex_vad_eou_stress__r1.mp3) / [json](../results/full_matrix_v1/per_run/C2_headset_mas_svad__S10_duplex_vad_eou_stress__r1/result.json) |
| `C3_pns_rawec_full` | r1 | partial | no | 31.6% | 84.6% | 3/3 (100.0%) | 1 | — | 1/3 (33.3%) | 0/1 (0.0%) | 1/1 (100.0%) | [mp3](../audio/runs/C3_pns_rawec_full__S10_duplex_vad_eou_stress__r1.mp3) / [json](../results/full_matrix_v1/per_run/C3_pns_rawec_full__S10_duplex_vad_eou_stress__r1/result.json) |
| `C4_pns_mas_plain_svad` | r1 | fail_eval | no | 72.4% | 69.2% | 1/3 (33.3%) | 0 | — | 1/2 (50.0%) | 1/1 (100.0%) | 1/1 (100.0%) | [mp3](../audio/runs/C4_pns_mas_plain_svad__S10_duplex_vad_eou_stress__r1.mp3) / [json](../results/full_matrix_v1/per_run/C4_pns_mas_plain_svad__S10_duplex_vad_eou_stress__r1/result.json) |
| `C5_recommended` | r1 | partial | no | 28.8% | 92.3% | 3/3 (100.0%) | 1 | — | 1/3 (33.3%) | 0/1 (0.0%) | 1/1 (100.0%) | [mp3](../audio/runs/C5_recommended__S10_duplex_vad_eou_stress__r1.mp3) / [json](../results/full_matrix_v1/per_run/C5_recommended__S10_duplex_vad_eou_stress__r1/result.json) |
| `C5_recommended` | r2 | partial | no | 27.1% | 92.3% | 3/3 (100.0%) | 1 | — | 1/3 (33.3%) | 0/1 (0.0%) | 1/1 (100.0%) | [mp3](../audio/runs/C5_recommended__S10_duplex_vad_eou_stress__r2.mp3) / [json](../results/full_matrix_v1/per_run/C5_recommended__S10_duplex_vad_eou_stress__r2/result.json) |
| `C5_recommended` | r3 | partial | no | 25.0% | 92.3% | 2/3 (66.7%) | 1 | — | 1/3 (33.3%) | 0/1 (0.0%) | 1/1 (100.0%) | [mp3](../audio/runs/C5_recommended__S10_duplex_vad_eou_stress__r3.mp3) / [json](../results/full_matrix_v1/per_run/C5_recommended__S10_duplex_vad_eou_stress__r3/result.json) |

## 5. 关键机制取证与工程落地建议（来自事件日志与消融对照）

1. **无噪音纯净基线（`S0_clean_baseline`, ∞ dB）根因修复与 4 轮车内控制+问答升级：全矩阵 10/10 PASS，PNS 安静环境零副损伤**：
   - **旧版纯静音为何未能 PASS 的根因取证**：早期版本中 `S0` 复用展会 3 轮 `booth_assistant` 提示词，而系统指令要求预约前必须二次口头确认——导致即使 `C5`/`C2`/`C4` 取得 `0.0% CER` 与 `100% KW`（完整识别姓氏“陈”、时段“15:30”与 11 位手机号），`gpt-realtime-2.1` 仍保守追问确认（“请问登记为陈先生还是陈女士？”），固定 3 轮录音无法提供第 4 轮应答，从而被判 `2/3 Tool` 未 PASS。解除该提示词陷阱后（信息齐全即直接预约），同步将 `S0` 升级为更贴近车载量产的 **4 轮纯静音车内多轮混合交互（控制类 + 问答 Query，共 7 个工具调用）**：T1 多域车控（空调 22°C + 关车窗 + 暖白色氛围灯）→ T2 问答查询（上海天气 + 是否适合开窗透气）→ T3 知识问答与 POI 查询（胎压复位方法 + 附近快充站）→ T4 连续车控（导航浦东机场 T2 + 主驾座椅通风 2 档）。
   - **升级后实测结果**：`S0_clean_baseline` **10/10 场次 100% PASS（70/70 工具全部命中，10/10 零重叠）**。其中 **`C5_recommended`**（3 轮复测）连续 12/12 轮次保持 **0.0% CER、100.0% 关键词召回、21/21 (100.0%) Tool 准确**，首包延迟中位数 `2050 ms`（仅比 `C0_default` 的 `2000 ms` 高 `+50 ms`），有效单价 `$0.0729/min` 甚至略低于 `C0_default`（`$0.0741/min`）。反观 `C0_default`（`gpt-4o-transcribe`）3 轮虽全过，但平均 CER 为 `2.3%`（r2 出现 1 处近音错字“适→是”，r3 Turn 2 发生简体→繁体漂移“順便說說，今天是不適合開窗透氣”），印证 `azure-speech-streaming` + `PNS(mas_dns)` 在纯静音多轮混合交互下既无音质副损伤，又具更高中文规范度。
2. **默认 `server_vad` 在连续展会人声底噪（`<= +5 dB`）下发生彻底死锁，而 `azure_semantic_vad` + `mas_dns` 可保持系统可用**：
   - 解除 `booth_assistant` Turn 3 二次确认陷阱并重跑 `S1`（+15 dB）全套 10 场后，**`C5_recommended`** 3 轮 Tool 准确跃升至 **9/9 (100.0%)**、平均 CER 降至 **3.6%**、关键词召回 **100.0%**、空闲误触 **0/3**、播报误打断 **0/3**（仅因 T1 尾部漏入 2 字旁人尾音 `老王起` 记为 `partial`，T2/T3 均零泄漏）；**`C3_pns_rawec_full`** 在 `S1` 取得完整 **PASS**（`0.9% CER` / `3/3 Tool` / `0` 泄漏）。反观 `C0_default` 在 `+15 dB` 下 3 轮 Tool 仅 **3/9 (33.3%)**（0/3、2/3、1/3，2 fail / 1 partial）。
   - 在 `S2` (+5 dB)、`S3` (0 dB)、`S4` (-5 dB) 下，`C0_default` 与 `C1_default_dns` 的 `server_vad` 持续处于语音激活状态，整场无法触发 `speech_stopped`，导致 0 响应、0 工具调用（`S2` 三轮复测 `C0_default` 3/3 全部死锁）；开启 `azure_semantic_vad` + `mas_dns` 后，`C5_recommended` 在 `S2`（+5 dB）3 轮 0 死锁且维持 **6/9 (66.7%)** 业务工具完成，直至 `<= 0 dB`（旁人多说话人能量等于或高于主说话人）才逼近单麦声学物理极限。
3. **`detection_input: "mas_dns"` 在中低信噪比下显著稳于 `"raw_ec"`（`C5` vs `C3`）**：
   - 尽管 `C3_pns_rawec_full` 在轻噪 `S1` (+15 dB) 单轮拿到 PASS，但在全矩阵平衡 `r1`（11 场景）中仅将 `detection_input` 从 `mas_dns` 改为 `raw_ec`，就在 `S2` (+5 dB) 出现严重旁人长句锁定（单场 CER 飙升至 552.9%）、在 `S3`/`S4` 出现 2 场零响应死锁、在纯宽带风雨路噪 `S5` 下丢失低信噪比轮次，全矩阵工具准确率跌至 **35/48 (72.9%)**（`C5` 为 **39/48 = 81.2%**，且封顶 CER `34.6%` 显著优于 `C3` 的 `41.2%`）。`mas_dns` 先经过深度降噪再喂给说话人检测器，对稳态宽带噪音和展会多说话人底噪均显著更稳健。
4. **`speech_start_detection` + `turn_taking_classifier` 是消除播报期主说话人附和（"嗯，好的，你继续说"）误打断的决定性开关（`C5` vs `C0` / `C2` / `C4`）**：
   - 未开启 `speech_start_detection` + `turn_taking_classifier` 的对照组（`C0`/`C1`/`C2`/`C4`）在 `S10` 中 100% 被主说话人附和误打断（`C0_default` 3/3 全部误打断）。
   - 开启 `while_assistant_speaking: { num_words: 1, turn_taking_classifier: { threshold: 0.5 } }`（`C5_recommended` 与 `C3`）后，AI 播报期附和误打断降至 **0/3 (0.0%)**，同时对真正的新指令打断（"等等，先停一下，别查西湖了，直接帮我导航到上海浦东国际机场二号航站楼"）保持 **3/3 (100.0%)** 稳定召回（`C0_default` 仅 1/3）。
5. **语义 EOU (`microsoft-decision-1` / `1.1`) 的真实停顿容忍窗口边界（`S10` vs `S8`/`S9`）**：
   - 无 EOU 的对照组（`C0`/`C1`/`C4`，仅 `silence_duration_ms: 500`）在 `S10` Turn 2 的 1.5 s 语义未完停顿（"明白了，那先帮我查一下……[1.5s]……杭州西湖景区附近的停车场"）处高频过早抢话；加入语义 EOU 后，`C5_recommended` 在 `S10` 3 轮复测中达成 **0/3 (0.0%) 抢话**（`C0_default` 为 2/3）。
   - 但在 `S8` 强开窗风振噪声叠加 1.4 s 停顿时，`C5_recommended` 与 `C0_default` 均有 2/3 轮抢话，表明极高非人声底噪会压缩语义 EOU 的物理等待上限；对于强噪音慢语速场景（车载/老年客服），建议将 `silence_duration_ms` 从 `500` 微调至 `700–800 ms`。
6. **纯非人声噪音（`S5`–`S7`）与静音启动开窗爬坡（`S8`–`S9`）中的 PNS 声纹边界**：
   - **纯非人声（风/雨/路噪/鸣笛/键盘/门响/MUSAN 多展台 BGM）**：升级 `S7` 为真实多展台动态音量 BGM 后，平衡 `r1`（`S5+S6+S7`，每配置 `n=3`）下仅 **`C5_recommended`**（CER 9.9% / KW 87.2% / Tool **12/12 = 100.0%**）与 **`C4_pns_mas_plain_svad`**（CER 11.6% / KW 83.9% / Tool **12/12 = 100.0%**）保持 100% 业务工具完成率，`C0`/`C1`/`C2` 均为 11/12 (91.7%)，`C3` (`raw_ec`) 降至 10/12 (83.3%)，所有配置均保持 0 次非人声误打断；3 轮稳定性复测（`S5+S6+S7`，`n=9`）中 `C5_recommended` 总体以 **34/36 (94.4%)** Tool 准确与 **14.1%** CER 领先 `C0_default`（33/36 = 91.7% / 15.9% CER）：瞬态冲击 `S6` 达 15/15 (100%)、`S7` 多展台 BGM 达 12/12 (100%)，在 `-3 dB` 极限风雨路噪 `S5` 仍以 7/9 (77.8%) 领先 `C0_default` 的 6/9 (66.7%)。
   - **静音启动开窗爬坡（`S8` 纯风振 vs `S9` 风振+后排乘客混合）**：在 `S8` 纯非人声开窗爬坡下 `C5_recommended` 3 轮拿下 **21/21 (100.0%)** Tool 准确（`C0_default` 18/21 = 85.7%）；但在 `S9` 中当主说话人完全沉默且近场高能量后排乘客单独发出清晰长句时，若仅凭前 1 轮短句声纹，PNS 仍会被高 SNR 独立旁人唤醒（3/3）。工程上建议：静音冷启动阶段引导用户说满 3–5 秒自然句完成声纹稳定注册，并结合业务层的意图过滤/静默门限兜底。
7. **开源基准语料 MUSAN (OpenSLR SLR17) 升级 `S7` 展厅多展台 BGM 的前后对比取证**：
   - **天花板效应消除**：旧版单调合成和弦循环下 6 组配置全部获得 `PASS | 0.0% CER | 100% KW | 4/4 Tool`，完全无法区分真实展厅背景音乐压力；替换为基于开源 **MUSAN (OpenSLR SLR17)** 5 首零人声纯器乐曲目构建的 60 s 三层多展台动态音量混音（主展台电音轮播 + 邻台 Hip-Hop 节拍渗漏 + 邻台现场爵士铜管渗漏，`activeRMS=3800`，1 s 窗 RMS 动态起伏 `6.46 dB`，经 Azure Speech Fast Transcription `en-US`/`zh-CN` 验证 `0 phrases`）后，10 场实测依然保持 **0/10 空闲误触** 与 **10/10 双声道重叠 QA PASS (0 ms)**，但成功拉开了各降噪配置的真实鲁棒性差距：
   - **6 组配置前后对照（旧合成 BGM `r1` → 新 MUSAN SLR17 多展台 BGM）**：
     - `C0_default`（3 轮复测）：`PASS (0.0% CER, 4/4)` → **3/3 PASS，`0.0% CER` / `100% KW` / `12/12 (100.0%) Tool`**（`gpt-4o-transcribe` 无降噪在纯乐器混音下保留完整高频辅音，但须注意它在有旁人语音的 `S1–S4` 会彻底死锁）。
     - `C5_recommended`（3 轮复测）：`PASS (0.0% CER, 4/4)` → **2 PASS + 1 PARTIAL，`1.1% avg CER`（r1=0.0% / r2=3.3% / r3=0.0%）/ `93.3% KW` / `12/12 (100.0%) Tool`**；即使 `r3` Turn 3 落入音乐高潮谷点（实测有效 SNR `-3.27 dB`）仍实现 `0.0% CER` 与全工具命中，`r2` 仅轻微漏/错两字（"收费站"→"收费"、"车窗"→"侧窗"，有效 SNR `-3.06 dB`）但 4 个业务工具全部正确调用。
     - `C4_pns_mas_plain_svad`（`r1`）：`PASS (0.0% CER, 4/4)` → **PASS，`3.2% CER` / `90.0% KW` / `4/4 (100.0%) Tool`**（仅轻微近音替换 "电视塔"→"电视台"、"关上"→"关闭"）。
     - `C3_pns_rawec_full`（`r1`）：`PASS (0.0% CER, 4/4)` → **PARTIAL，`3.7% CER` / `90.0% KW` / `3/4 (75.0%) Tool`**（Turn 1 有效 SNR `+1.17 dB` 下丢失 "川菜馆"，仅查询泛化 `query="餐厅"`）。
     - `C2_headset_mas_svad`（`r1`）：`PASS (0.0% CER, 4/4)` → **PARTIAL，`6.6% CER` / `90.0% KW` / `3/4 (75.0%) Tool`**——Turn 3 落入强鼓点/铜管高潮（有效 SNR `-1.02 dB`）时将 "把车窗都关上" 误识别为 "把车窗都跟上一点"，引发**指令语义反转**：调用 `control_window({position:"all", open_percent:20})`（误开窗 20% 而非关闭至 0%）。
     - `C1_default_dns`（`r1`）：`PASS (0.0% CER, 4/4)` → **PARTIAL，`10.1% CER` / `80.0% KW` / `3/4 (75.0%) Tool`**（Turn 1 丢 "川菜馆"→"餐馆"，Turn 2 有效 SNR `-0.13 dB` 下出现繁体漂移 "儘量避開收費站"，Turn 3 有效 SNR `-0.98 dB` 下 "二十三度"→"二十三点"）。
   - **动态音量相位耦合说明**：由于 60 s MUSAN 三层混音具有真实展厅 `6.46 dB` 瞬时响度起伏，各配置 AI 第 1/2 轮播报时长微小差异会自然改变 Turn 2/Turn 3 落入音乐强弱拍的相对相位（本批 10 场实测 Turn 2 有效 SNR 分布 `-0.13 dB` 至 `+6.60 dB`，Turn 3 有效 SNR 分布 `+0.09 dB` 低至 `-3.27 dB`）；这正体现真实动态音乐与稳态合成循环的本质差异，也是对核心配置执行 `r1–r3` 复测的必要原因。
8. **全局综合排名与终端选型建议（`C5` 开放麦/车载/展会 vs `C2` 近讲耳麦）**：
   - **全矩阵平衡 `r1`（11 场景 66 场，48 工具检查）**：**`C5_recommended`** 以 **34.6% 封顶 CER（全矩阵最低）** 与 **39/48 (81.2%) 工具准确率（并列最高）** 居综合首位，并同时兼顾 `1/1` 真打断、`0/3` 附和误打断（S10 3 轮）与仅 `1` 场死锁（-5 dB 物理极限）；全量 29 场头对头复测（132 工具）下 `C5` 以 **115/132 (87.1%) Tool / 28.3% 封顶 CER / 1 死锁** 全面领先 `C0_default`（**98/132 = 74.2% Tool / 35.5% 封顶 CER / 5 死锁**）。
   - **近讲抗噪耳麦场景（`C2`）**：`C2_headset_mas_svad`（`azure_deep_noise_suppression_headset` + `mas_dns` + 普通 `azure_semantic_vad`）在平衡 `r1` 取得 `35.0%` 封顶 CER（`17.2%` 中位 CER）、`39/48 (81.2%)` 工具准确率、`0` 死锁与更低的 `$0.0712/min` 单价；但在 MUSAN 动态音乐 `S7` 强起伏段出现“关窗→开窗 20%”误操作，且缺少 `turn_taking_classifier` 无法过滤播报期附和误打断。若终端为**单人近讲耳麦**，可在 `azure_deep_noise_suppression_headset (mas_dns)` 基础上叠加 `turn_taking_classifier` + `microsoft-decision-1.1`。
   - **开放麦/车载/展会场景（`C5`）**：若存在多展台动态 BGM、车窗开闭风噪或旁人语音干扰，应优先采用推荐配置 **`C5_recommended`**（`azure_personal_noise_suppression` + `detection_input: "mas_dns"` + `azure_semantic_vad` + `speech_start_detection` + `turn_taking_classifier` + `microsoft-decision-1.1` + `azure-speech-streaming`）。

## 6. 6 类 Token 成本拆解、计费口径与协议约束披露

### 6.1 计费口径与协议硬约束披露
- **价格映射披露**：当前 `eastus2` 预览模型 `gpt-realtime-2.1` 在 `src/pricing.ts` 中按公开 `gpt-realtime` 6 类 Token 列表价估算（Text In `$4.00/1M`、Cached Text `$0.40/1M`、Audio In `$32.00/1M`、Cached Audio `$0.40/1M`、Text Out `$16.00/1M`、Audio Out `$64.00/1M`）。若后续 Azure 官方对 `gpt-realtime-2.1` 发布差异化 GA 单价，可按 `summary.json` 与各 `result.json` 中的原始 6 类 Token 计数无损重算。
- **语义 EOU 模型版本变更披露（`microsoft-decision-1` → `microsoft-decision-1.1`）**：在重测升级后的 `S0_clean_baseline` 与 `S1_exhibition_human_15db`（20 场实测）期间，Azure Voice Live `eastus2`（`2026-07-15`）服务端已正式下线 `microsoft-decision-1`（返回 `not supported`）并升级至 `microsoft-decision-1.1`。因此 `cases/configs.json` 中 `C3`/`C5` 已同步切换为 `microsoft-decision-1.1`；本报告 102 场数据中 `S0`/`S1` 的 8 场 EOU 实测回显为 `microsoft-decision-1.1`，先前完成的 `S2`–`S10` 的 32 场 EOU 实测保留原始 `microsoft-decision-1` 回显，每场准确版本均记录于对应 `result.json` 与 `player-data.json` 的 `eouModel` 字段中。
- **转写模型协议硬约束披露**：实测 Azure Voice Live `2026-07-15` 服务端强制校验 `azure-speech-streaming` 只能与 `azure_semantic_vad*` 搭配（若在 `server_vad` 下强行指定，服务端立即返回 `streaming_transcription_requires_local_vad`），且 `azure-speech-streaming` 要求完整 BCP-47 语种码 `"zh-CN"`。因此默认对照组 `C0_default` 与 `C1_default_dns` 在 `server_vad` 下使用 `gpt-4o-transcribe` (`"language": "zh"`)，而 `C2`–`C5` 统一使用 `azure-speech-streaming` (`"language": "zh-CN"`)。

### 6.2 全量运行 6 类 Token 成本拆解（All Runs）

| Config | Runs (死锁) | Text In ($) | Cached Text ($) | Audio In ($) | Cached Audio ($) | Text Out ($) | Audio Out ($) | Total ($) | 总时长 (min) | 加权 USD/min | 有效对话 USD/min |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `C0_default` | 29 (5锁) | 0.1255 | 0.0838 | 0.3202 | 0.0079 | 0.1908 | 1.8291 | **$2.5575** | 63.84 | $0.0401 | **$0.0656** |
| `C1_default_dns` | 11 (3锁) | 0.0491 | 0.0313 | 0.1206 | 0.0033 | 0.0695 | 0.6776 | **$0.9515** | 27.41 | $0.0347 | **$0.0761** |
| `C2_headset_mas_svad` | 11 (0锁) | 0.0574 | 0.0339 | 0.1456 | 0.0036 | 0.0919 | 0.8418 | **$1.1743** | 16.49 | $0.0712 | **$0.0712** |
| `C3_pns_rawec_full` | 11 (2锁) | 0.0544 | 0.0318 | 0.1649 | 0.0039 | 0.0800 | 0.9004 | **$1.2355** | 25.87 | $0.0478 | **$0.0775** |
| `C4_pns_mas_plain_svad` | 11 (0锁) | 0.0542 | 0.0348 | 0.1578 | 0.0034 | 0.0902 | 0.9021 | **$1.2426** | 17.18 | $0.0723 | **$0.0723** |
| `C5_recommended` | 29 (1锁) | 0.1526 | 0.1019 | 0.3970 | 0.0101 | 0.2451 | 2.8668 | **$3.7735** | 47.72 | $0.0791 | **$0.0811** |

### 6.3 服务端原生默认配置快照（`C0_default` `session.created` 实测回显）
```json
{
  "turn_detection": {
    "type": "server_vad",
    "threshold": 0.5,
    "prefix_padding_ms": 300,
    "silence_duration_ms": 500,
    "create_response": true,
    "interrupt_response": true,
    "idle_timeout_ms": null,
    "speech_duration_ms": null,
    "auto_truncate": false,
    "appended_text_after_truncation": null
  },
  "input_audio_noise_reduction": null,
  "input_audio_echo_cancellation": null,
  "input_audio_transcription": null
}
```

### 6.4 推荐配置生效校验快照（`C5_recommended` `session.updated` 实测回显，Echo Validation: PASS）
```json
{
  "turn_detection": {
    "type": "azure_semantic_vad",
    "threshold": 0.5,
    "prefix_padding_ms": 300,
    "silence_duration_ms": 500,
    "create_response": true,
    "interrupt_response": true,
    "idle_timeout_ms": null,
    "profile": "classic",
    "end_of_utterance_detection": {
      "model": "microsoft-decision-1.1",
      "threshold": null,
      "threshold_level": null,
      "timeout": null,
      "assistant_backchannel": null,
      "instructions": null,
      "criteria": null,
      "early_judgement_silence_ms": null
    },
    "neg_threshold": null,
    "speech_duration_ms": null,
    "window_size": null,
    "distinct_ci_phones": null,
    "require_vowel": null,
    "require_vowel_assistant_speaking": null,
    "remove_filler_words": false,
    "languages": null,
    "auto_truncate": false,
    "appended_text_after_truncation": null,
    "speech_start_detection": {
      "while_assistant_speaking": {
        "num_words": 1,
        "turn_taking_classifier": {
          "threshold": 0.5,
          "instructions": null,
          "criteria": null
        },
        "acknowledgement_phrases": [],
        "interruption_phrases": []
      },
      "while_assistant_not_speaking": {
        "num_words": 0,
        "turn_taking_classifier": null
      }
    }
  },
  "input_audio_noise_reduction": {
    "type": "azure_personal_noise_suppression",
    "detection_input": "mas_dns"
  },
  "input_audio_echo_cancellation": null,
  "input_audio_transcription": {
    "model": "azure-speech-streaming",
    "language": "zh-CN",
    "prompt": null,
    "delay": null,
    "custom_speech": null,
    "phrase_list": null,
    "diarization": null,
    "speaker_references": null
  }
}
```

## 7. 双声道音频重叠 QA 与方法论说明

- **Stereo Overlap QA (`0.25s` 窗口, RMS > 300)**: 97/102 次运行无非预期 >=1.0s 重叠抢话。
- **检出非预期重叠的运行（重点用于观察 EOU 过早抢话 / 误触发抢话现象）**:
  - `C0_default` × `S5_nonhuman_steady_wind_rain` r3: 1 处非预期重叠，最长 1000 ms（[mp3](../audio/runs/C0_default__S5_nonhuman_steady_wind_rain__r3.mp3)）
  - `C0_default` × `S8_car_quiet_to_open_window_nonhuman` r1: 2 处非预期重叠，最长 1750 ms（[mp3](../audio/runs/C0_default__S8_car_quiet_to_open_window_nonhuman__r1.mp3)）
  - `C5_recommended` × `S1_exhibition_human_15db` r3: 1 处非预期重叠，最长 1250 ms（[mp3](../audio/runs/C5_recommended__S1_exhibition_human_15db__r3.mp3)）
  - `C5_recommended` × `S10_duplex_vad_eou_stress` r2: 1 处非预期重叠，最长 1000 ms（[mp3](../audio/runs/C5_recommended__S10_duplex_vad_eou_stress__r2.mp3)）
  - `C5_recommended` × `S3_exhibition_human_0db` r1: 1 处非预期重叠，最长 1000 ms（[mp3](../audio/runs/C5_recommended__S3_exhibition_human_0db__r1.mp3)）
- **方法论声明**:
  1. 所有主说话人与旁人语料由 Azure Neural TTS 合成后统一标定至 activeRMS = 3800.0（±0.05 dB）。非人声素材包括：本地真实风/雨/室内/键盘/鼠标/门响/铃声 WAV、DSP 合成的 55–260 Hz 路噪、18–32 Hz 开窗风振（Helmholtz buffeting）与双音喇叭，以及基于标准开源基准语料 **MUSAN (OpenSLR SLR17; Snyder et al., 2015)** 5 首纯器乐（`vocals=N`，经 Azure Speech Fast Transcription 验证 `0 phrases`）构建的 60 s 三层展厅多展台动态音量 BGM（`ambient_nonhuman_bgm_music.wav`，`activeRMS=3800.0`，1 s 窗 RMS 动态起伏 `6.46 dB`）。**采样率带宽披露**：MUSAN 原始 WAV 为 16 kHz（有效音频带宽 0–8 kHz），构建脚本以 3:2 多相滤波器无混叠重采样至 24 kHz 与主语音对齐；该带宽已完整覆盖人声基频、共振峰及绝大部分音乐主能量，高于 8 kHz 的空气感高频由静音填充。
  2. 运行器使用原生 WebSocket 直接收发完整 `session.update` / `session.updated` JSON，规避旧版 typed SDK 丢弃 `detection_input`、`speech_start_detection`、`turn_taking_classifier` 等新增字段的风险，并对每次运行强制执行 `requiredEchoChecks` 校验。
  3. 后处理评分已通过单元测试与无损 `reeval` 验证：旁人泄漏检测自动排除主说话人自身参考文本中合法出现的词汇（如"展台"），空闲/播报干扰审计窗口严格截止于下一主轮次 `userAudioStartOffsetMs` 之前，杜绝误计主说话人合法发言。
  4. 固定预录多轮语料无法像真实人类那样根据 Agent 意外追问动态改口，因此工具准确率与 CER/关键词/误触发/误打断指标需结合交互式试听页与 `events.jsonl` 联合解读。

### 7.1 开源音乐素材引用与许可归属（MUSAN / OpenSLR SLR17）

- **语料引用**: Snyder, D., Chen, G., & Povey, D. (2015). *MUSAN: A Music, Speech, and Noise Corpus*. [arXiv:1510.08484](https://arxiv.org/abs/1510.08484) · [OpenSLR SLR17](https://www.openslr.org/17/)。
- **混音衍生说明**: `fixtures/assets/ambient_nonhuman_bgm_music.wav` 由下方 5 首 MUSAN 纯器乐曲目（`vocals=N`）经 16→24 kHz 3:2 多相重采样、RMS 标定、邻台展厅 EQ/早反射滤波与三层动态音量曲线混音而成（完整元数据与 SHA-256 见 `fixtures/manifest.json`）：

| MUSAN Track ID | 曲名 / 专辑 | 创作者 | 风格 | 混音角色与截取片段 | 许可协议 | 原始来源 | SHA-256 (前 12 位) |
|---|---|---|---|---|---|---|---|
| `music-jamendo-0042` | **infradrums** (*male magnetics*) | Bod | electronica | 主展台前景 0–20 s (`45.0–66.2 s`) | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) | [Jamendo](https://www.jamendo.com/en/list/a85814/male-magnetics) | `739a5cdeaf3a` |
| `music-fma-0030` | **Hanami (花見)** (*Emotion Music*) | Fabian Measures | pop, electronica | 主展台前景 20–40 s (`30.0–51.2 s`) | [CC BY (FMA Attribution)](https://creativecommons.org/licenses/by/4.0/) | [FMA](http://freemusicarchive.org/music/Fabian_Measures/Emotion_Music) | `c6733283da80` |
| `music-fma-0101` | **Bacterial Love** (*Pop Singles Compilation 2014*) | Rolemusic | pop, electronica | 主展台前景 40–60 s (`35.0–56.2 s`) | [CC BY (FMA Attribution)](https://creativecommons.org/licenses/by/4.0/) | [FMA](http://freemusicarchive.org/music/Rolemusic/Pop_Singles_Compilation_2014) | `1495f8052b69` |
| `music-fma-0117` | **My Love** (*Give Me a Beat*) | Tricky Diesel | hiphop | 邻台 A 渗漏 (`120–4800 Hz`, `-13.0`~`-2.8 dB`, `20.0–81.0 s`) | [CC BY (Creative Commons Attribution)](https://creativecommons.org/licenses/by/4.0/) | [FMA](http://freemusicarchive.org/music/Tricky_Diesel/Give_Me_a_Beat) | `b83149a2fccf` |
| `music-fma-0118` | **Live At Blues Alley (track music-fma-0118)** (*Live At Blues Alley*) | U.S. Army Blues | jazz, blues | 邻台 B 渗漏 (`180–5200 Hz`, `-13.5`~`-3.5 dB`, `30.0–91.0 s`) | [Public Domain Mark 1.0](https://creativecommons.org/publicdomain/mark/1.0/) | [FMA](http://freemusicarchive.org/music/US_Army_Blues/Live_At_Blues_Alley/) | `94146a86728d` |
