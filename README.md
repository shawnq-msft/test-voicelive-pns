# Azure Voice Live 降噪（PNS / DNS）、动态 VAD 与语义 EOU 基准测试

> **102-run real-time (`1×`) benchmark** evaluating Azure AI Speech Voice Live **Personal Noise Suppression (`azure_personal_noise_suppression`)**, **Dynamic VAD (`speech_start_detection` + `turn_taking_classifier`)**, and **Semantic EOU (`microsoft-decision-1` / `microsoft-decision-1.1`)** across a **4-turn noise-free in-car Control + Q&A baseline (`S0`, `∞ dB`)**, human exhibition babble (`+15` to `-5 dB`), non-human steady/impulsive noise and an open-source **MUSAN (OpenSLR SLR17)** multi-booth dynamic-volume exhibition BGM mix, quiet-start car-window noise ramps, and full-duplex barge-in / pause stress tests.

[![Live Interactive Stereo Player](https://img.shields.io/badge/Live%20Player-GitHub%20Pages%20(%E5%8F%8C%E5%A3%B0%E9%81%93%E8%AF%95%E5%90%AC%E5%8F%B0)-0284c7?style=for-the-badge)](https://shawnq-msft.github.io/test-voicelive-pns/)
[![Full Chinese Report](https://img.shields.io/badge/Report-%E5%AE%8C%E6%95%B4%E4%B8%AD%E6%96%87%E6%B5%8B%E8%AF%84%E6%8A%A5%E5%91%8A-16a34a?style=for-the-badge)](./docs/pns_benchmark_report.md)
[![Results CSV](https://img.shields.io/badge/Data-102%20Runs%20CSV%20%2F%20JSON-6366f1?style=for-the-badge)](./results/full_matrix_v1/results.csv)

---

## 🎧 在线交互式双声道试听台 (Focus-First Interactive Stereo Player)

在线试听台采用**重点前置 + 自动择优排序 + 明细按需折叠**设计，可直接在线试听全部 **102 场实测双声道对话录音** 与 **55 条 24 kHz 校准输入音频样例**（支持 Web Audio API **左声道 AI 输出 / 右声道校准带噪输入独立静音切换**）：

- **主试听台入口**：[https://shawnq-msft.github.io/test-voicelive-pns/](https://shawnq-msft.github.io/test-voicelive-pns/)
- **极简信息架构**：
  - **5 大核心高价值场景置顶**（`S0` 纯静音 4 轮车内控制+问答基线、`S2` 展厅 +5 dB 人声、`S8` 车内静音→渐开车窗风振、`S7` 展厅 MUSAN 多展台动态 BGM、`S10` 全双工附和/停顿/打断压测），其余 6 个压力/补充场景默认折叠；
  - **每场景自动按综合效果排序**，表现最佳配置排在 **`#1 本场景最佳`**；默认展示 **4 组核心配置**（`C5 / C2 / C1 / C0`），可一键切换 `仅看 C5 vs C0` 或 `全部 6 组消融`；
  - **首屏克制、明细折叠**：卡片首屏仅展示排名、状态、播放器与核心 3–4 项指标；逐轮转写、工具校验、干扰事件、6 维成本明细，以及底部的「纯静音根因与升级说明 / 完整记分卡 / 配置 JSON / 55 条输入素材库」均折叠按需展开。
- **一键直达关键对比样例**：
  - 🫧 **纯静音 4 轮车内「控制 + 问答」基线（`S0` `∞ dB`：10/10 全员 PASS · 70/70 工具命中，`C5` `0.0% CER / 100% KW` 零副损伤）**：[打开 `S0` 对比](https://shawnq-msft.github.io/test-voicelive-pns/#scenario=S0_clean_baseline&configs=h2h&rep=1)
  - 🔥 **展会 +5 dB 人声干扰（`S2`：`C0` 3/3 零响应死锁 vs `C5` 存活并完成 6/9 工具调用）**：[打开 `S2` 对比](https://shawnq-msft.github.io/test-voicelive-pns/#scenario=S2_exhibition_human_5db&configs=h2h&rep=1)
  - 🚗 **先静音启动 → 渐开车窗强风振（`S8`：`C5` 21/21 满分工具准确率 vs `C0` 18/21）**：[打开 `S8` 对比](https://shawnq-msft.github.io/test-voicelive-pns/#scenario=S8_car_quiet_to_open_window_nonhuman&configs=h2h&rep=1)
  - 🎵 **MUSAN (OpenSLR SLR17) 展厅多展台动态 BGM（`S7`：`C5` 12/12 Tool 稳健 vs `C1`/`C2`/`C3` 降级与 `C2` 关窗反开窗）**：[打开 `S7` 6组全展](https://shawnq-msft.github.io/test-voicelive-pns/#scenario=S7_nonhuman_bgm_music&configs=all6&rep=1)
  - ⚡ **全双工压测（`S10`：附和 `"嗯好的"` 0/3 误打断 + 1.5s 停顿 0/3 抢话 + 100% 真打断）**：[打开 `S10` 对比](https://shawnq-msft.github.io/test-voicelive-pns/#scenario=S10_duplex_vad_eou_stress&configs=h2h&rep=1)
  - 🗣️ **展会 +15 dB 轻度人声干扰（`S1`：移除多余确认陷阱后 `C5` 9/9 工具满分 vs `C0` 3/9）**：[打开 `S1` 对比](https://shawnq-msft.github.io/test-voicelive-pns/#scenario=S1_exhibition_human_15db&configs=h2h&rep=1)
  - 🌧️ **纯非人声：0 → -5 dB 宽带狂风/暴雨/路噪（`S5`：`C5` 7/9 vs `C0` 6/9）**：[打开 `S5` 对比](https://shawnq-msft.github.io/test-voicelive-pns/#scenario=S5_nonhuman_steady_wind_rain&configs=h2h&rep=1)
  - ⌨️ **纯非人声：键盘/鼠标/铃声/车门/鸣笛瞬态冲击（`S6`：0/9 误打断 + 15/15 工具准确率）**：[打开 `S6` 对比](https://shawnq-msft.github.io/test-voicelive-pns/#scenario=S6_nonhuman_impulsive_transients&configs=h2h&rep=1)
  - 🧩 **边界场景：开窗风噪 + 近场后排乘客独白（`S9`：单麦 PNS 真实物理边界）**：[打开 `S9` 对比](https://shawnq-msft.github.io/test-voicelive-pns/#scenario=S9_car_quiet_to_open_window_hybrid&configs=h2h&rep=1)
  - 🎙️ **全部 55 条 24 kHz 校准输入素材（含 `S0` 4 轮车内语料与 MUSAN 5 首开源器乐混音 BGM）**：[展开 55 条输入音频](https://shawnq-msft.github.io/test-voicelive-pns/#foldFixtures)

> **声道说明**：全部 102 场 MP3 均采用 `-joint_stereo 0` 严格分离编码（24 kHz, 64 kbps, 2 ch）：**左声道 (L) = Agent 可听输出**（含打断立即 flush），**右声道 (R) = 实际送入 Voice Live 的校准输入音频**。

---

## 🎯 测试环境与重点对比配置

- **Region / API Version**: `eastus2` / `2026-07-15`
- **Model / Agent Voice**: `gpt-realtime-2.1` / `zh-CN-XiaoxiaoMultilingualNeural` (`@azure/ai-voicelive@1.0.0-beta.4`)
- **测试规模**: **102 次** 严格 `1×` 实时多轮对话（**0 次**基础设施错误，总时长 `198.49 min`，列表价总计 **`$10.9348`**，总加权 **`$0.0551/min`**）
  - **严格平衡 6×11 消融矩阵 (`r1`)**: 6 组配置 × 11 个场景（含升级版 `S0` 4 轮纯静音车内基线与 MUSAN 多展台 `S7`）= `66` 场
  - **重点场景 3 轮稳定性复测 (`r2–r3`)**: `C0_default` vs `C5_recommended` 在 9 个核心场景（`S0, S1, S2, S5, S6, S7, S8, S9, S10`）各补跑 2 轮 = `36` 场（合并 `r1–r3` 每配置 `n = 27` 场，共 `54` 场，含 `126` 项工具检查）

### 被测推荐配置 (`C5_recommended`)

```json
{
  "turn_detection": {
    "type": "azure_semantic_vad",
    "threshold": 0.5,
    "prefix_padding_ms": 300,
    "silence_duration_ms": 500,
    "speech_start_detection": {
      "while_assistant_speaking": {
        "num_words": 1,
        "turn_taking_classifier": { "threshold": 0.5 }
      },
      "while_assistant_not_speaking": { "num_words": 0 }
    },
    "end_of_utterance_detection": { "model": "microsoft-decision-1.1" }
  },
  "input_audio_noise_reduction": {
    "type": "azure_personal_noise_suppression",
    "detection_input": "mas_dns"
  },
  "input_audio_transcription": {
    "model": "azure-speech-streaming",
    "language": "zh-CN"
  }
}
```

> **协议约束与 EOU 模型版本透明披露**：
> 1. Voice Live `2026-07-15` 服务端要求 `azure-speech-streaming` 必须搭配 `azure_semantic_vad*`（使用 `server_vad` 会返回 `streaming_transcription_requires_local_vad`），因此 `C0_default` / `C1_default_dns`（使用 `server_vad`）采用默认 `gpt-4o-transcribe` (`language: "zh"`)，其余 `azure_semantic_vad` 配置统一使用 `azure-speech-streaming` (`language: "zh-CN"`)。详见 [cases/configs.json](./cases/configs.json)。
> 2. 在重测升级后的 `S0` / `S1`（20 场）期间，Azure `eastus2` 后端将语义 EOU 模型 ID 从 `microsoft-decision-1` 升级为 `microsoft-decision-1.1`（旧 ID 返回 `not supported`）。因此 `cases/configs.json` 已同步切换为 `microsoft-decision-1.1`；本批 102 场数据中 `S0`/`S1` 的 8 场 EOU 实测回显为 `microsoft-decision-1.1`，其余 `S2–S10` 的 32 场 EOU 实测保留原 `microsoft-decision-1` 回显，每场实际版本均如实记录于 `result.json` 与 `player-data.json`。

---

## 📊 核心结果总览 (Key Benchmark Results)

### 1. 推荐配置 (`C5_recommended`) vs 默认配置 (`C0_default`) — 核心 9 场景 3 轮稳定性汇总 (`r1–r3`, `n = 27` / 配置)

| 核心指标 | `C0_default` (默认配置, `n=27`) | `C5_recommended` (推荐配置, `n=27`) | 差异 (`C5 − C0`) |
|---|---:|---:|---|
| **零响应死锁场次 (0-response / `$0`)** | `3/27` (`S2` 3/3 死锁) | **`0/27`** | **-3 场（彻底消除 +5 dB 死锁）** |
| **业务 Tool 调用与槽位准确率** | `98/126` (`77.8%`) | **`115/126` (`91.3%`)** | **`+13.5 pp`** |
| **核心槽位/关键词召回率** | `73.0%` | **`82.1%`** | **`+9.1 pp`** |
| **封顶平均 CER (`min(CER,100%)`) / 中位 CER** | `30.8%` / `15.3%` | **`23.0%` / `12.6%`** | **`-7.8 pp`**（均含 `S0` 基线与 MUSAN `S7`） |
| **播报期主说话人附和 (`"嗯，好的，你继续说"`) 误打断** | `3/3` (`100.0%`) | **`0/3` (`0.0%`)** | **`-100.0 pp`（完全免疫）** |
| **播报期纯非人声瞬态噪音误打断** | `0/9` (`0.0%`) | **`0/9` (`0.0%`)** | `0.0 pp` |
| **真实用户打断召回率（止音延迟中位数）** | `1/3` (`33.3%`, `400 ms`) | **`3/3` (`100.0%`, `1300 ms`)** | **`+66.7 pp`** |
| **EOU 句中停顿 (`1.4–1.5s`) 过早抢话** | `4/9` (`44.4%`, `S10: 2/3`) | **`2/9` (`22.2%`, `S10: 0/3`)** | **`-22.2 pp`（`S10` 降为 0）** |
| **空闲期误触发（旁人/瞬态/BGM）** | `3/18` (`16.7%`) | `4/18` (`22.2%`) | `+5.6 pp` |
| **首包 AI 音频延迟中位数** | `1800 ms` | `2100 ms` | `+300 ms`（纯静音 `S0` 仅 `+50 ms`） |
| **有效对话单价 / 含死锁总加权单价 (USD/min)** | `$0.0656` / `$0.0474` | **`$0.0804`** / `$0.0804` | 剔除 `$0` 死锁后 `C5` 仅高 `+$0.0148/min` |

> **关于 Deadlock / Survivorship Bias**：`C0_default` 在 `S2 (+5 dB)` 连续 3 轮全部进入 **0-response 死锁**（`server_vad` 被连续展会人声底噪卡住无法判停，整场 0 转写、0 Tool、`$0`、空等超时）。本报告严格区分**含死锁加权均值**与**剔除 `$0` 死锁后的有效对话单价**，并同时报告**封顶平均 CER** 与**中位 CER**。

### 2. 六组消融配置全景对比（严格平衡 `r1` 6×11 = 66 场，每配置 48 项工具检查）

| Config | 降噪 / Detection Input / VAD / EOU 组合 | 死锁 | Tool 准确率 | 封顶 CER (中位) | 关键词召回 | 附和误打断 | 真打断 | EOU 抢话 | 有效单价 (`USD/min`) |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `C0_default` | 无降噪 + `server_vad` + `gpt-4o-transcribe` | `3/11` | `31/48 (64.6%)` | `44.8% (43.9%)` | `59.9%` | `1/1` | `0/1` | `2/3` | `$0.0712` |
| `C1_default_dns` | `azure_deep_noise_suppression` + `server_vad` | `3/11` | `36/48 (75.0%)` | `45.5% (30.3%)` | `58.9%` | `1/1` | `1/1` | `2/3` | `$0.0761` |
| `C2_headset_mas_svad` | `azure_deep_noise_suppression_headset` (`mas_dns`) + 普通 `semantic_vad` | **`0/11`** | **`39/48 (81.3%)`** | `35.0% (17.2%)` | **`71.9%`** | `1/1` | `1/1` | **`0/3`** | **`$0.0712`** |
| `C3_pns_rawec_full` | `PNS (raw_ec)` + Dynamic VAD + `microsoft-decision-1(.1)` | `2/11` | `35/48 (72.9%)` | `41.2% (31.6%)` *(原始 139.1%)* | `68.8%` | **`0/1`** | `1/1` | `1/3` | `$0.0775` |
| `C4_pns_mas_plain_svad` | `PNS (mas_dns)` + 普通 `semantic_vad`（无 Dynamic VAD/EOU） | **`0/11`** | **`39/48 (81.3%)`** | `39.8% (31.6%)` | `70.0%` | `1/1` | `1/1` | `2/3` | `$0.0723` |
| **`C5_recommended`** | **`PNS (mas_dns)` + Dynamic VAD + `microsoft-decision-1(.1)` + Streaming ASR** | `1/11` *(`S4` -5dB)* | **`39/48 (81.3%)`** | **`34.6% (28.3%)`** | `68.1%` | **`0/1`** | **`1/1`** | `1/3` | `$0.0817` |

### 3. 纯静音基线根因修复与 4 轮车内「控制 + 问答」综合场景（`S0`）及展会人声退化曲线（`S1–S4`）

#### 为什么旧版纯静音（`S0`）未能 PASS？（根因取证与修复）
- **原因在于旧版测试用例的 Prompt 陷阱，而非 Voice Live / PNS 缺陷**：旧版 `S0` 复用 `booth_assistant` 展台预约人设，其系统提示要求调用 `book_demo_appointment` 前**必须先口头二次确认**客户姓名、时间与手机号。虽然所有 `azure-speech-streaming` 配置在纯静音下均取得 **`0.0% CER / 100% 关键词召回`**，但 `gpt-realtime-2.1` 在 Turn 3 准确听清全部槽位后主动追问了一句确认，而固定 3 轮预录音频没有第 4 轮答复，导致预约工具未触发（`2/3`）。
- **两项根因修正与重测验证**：
  1. **移除 `booth_assistant` 多余二次确认规则**：用户提供完整姓名、时间、手机号后直接调用 `book_demo_appointment`；重测 `S1 (+15 dB)` 验证，**`C5` 工具准确率立即升至 `9/9 (100.0%)`**（`3.6% CER / 100.0% KW / 0 误触发 / 0 误打断`），`C3` 达成 `PASS`（`0.9% CER / 3/3 Tool`）。
  2. **升级 `S0_clean_baseline` 为 4 轮车内「控制 + 问答」纯静音综合场景**（`cabin_assistant`，7 项工具检查）：
     - **Turn 1（车控类 · 双工具）**：查询当前剩余续航与四轮胎压 + 主驾空调调至 22°C（`get_vehicle_status` + `set_ac_temperature`）
     - **Turn 2（问答 Query · 实时天气与建议）**：查询苏州今天天气及是否适合开窗透气（`get_weather_forecast`）
     - **Turn 3（车控类 · 双工具）**：主驾车窗开到 30% + 播放轻音乐歌单且音量 40%（`control_window` + `play_music`）
     - **Turn 4（问答 + 检索复合）**：询问高速电量低于 20% 如何省电 + 检索 5 公里内快充站（`query_vehicle_guide` + `search_poi`）
- **升级后 `S0` 实测结果（10/10 全员 PASS · `70/70` 工具 100% 命中 · 零重叠）**：
  - **`C5_recommended`（3 轮）**：**3/3 PASS** · **`0.0%` CER** · **`100.0%` KW** · **`21/21` Tool** · 首包延迟中位 `2050 ms` · `$0.0729/min`
  - **`C0_default`（3 轮）**：**3/3 PASS** · `2.3%` CER（`r2` 轻微同音字 `"适→是"`、`r3` Turn 2 繁体漂移）· `97.8%` KW · `21/21` Tool · 首包延迟中位 `2000 ms` · `$0.0741/min`
  - **`C1 / C2 / C3 / C4`（`r1`）**：全部 **PASS** · `7/7` Tool · `100.0%` KW（`C1/C2/C3` 均 `0.0% CER`，`C4` `0.9% CER`）
  - **结论**：启用 PNS / 语义 VAD / 语义 EOU 在纯静音车内多轮控制+问答下**零副损伤**，首包延迟仅增 `+50 ms`，单价甚至略低于默认 `C0`。

#### 同源展会人声 `+15 dB → -5 dB` 退化轨迹（`S1–S4`）

| 场景 (有效 SNR) | `C0_default` 封顶 CER / KW / Tool / 死锁 | `C5_recommended` 封顶 CER / KW / Tool / 死锁 | `C2_headset` (`r1`) CER / KW / Tool |
|---|---|---|---|
| **`S0_clean_baseline` (`∞ dB`, 4 轮车内综合)** | `2.3%` / `97.8%` / `21/21` / `0/3` | **`0.0%` / `100.0%` / `21/21`** / `0/3` | **`0.0%` / `100.0%` / `7/7`** |
| **`S1` 展会人声 (`+15 dB`, 3 轮)** | `9.9%` / `93.3%` / `3/9` / `0/3` | **`3.6%` / `100.0%` / `9/9`** / `0/3` | `17.2%` / `100.0%` / `3/3` |
| **`S2` 展会人声 (`+5 dB`, 3 轮)** | `100.0%` / `0.0%` / `0/9` / **3/3 死锁** | **`54.7%` / `53.3%` / `6/9` / `0/3`** | `63.3%` / `60.0%` / `3/3` |
| **`S3` 展会人声 (`0 dB`, `r1`)** | `100.0%` / `0.0%` / `0/3` / **1/1 死锁** | `100% cap` (`122.2%`) / `10.0%` / `0/3` / `0/1` | `100% cap` (`123.8%`) / `20.0%` / `0/3` |
| **`S4` 展会人声 (`-5 dB`, `r1`)** | `100.0%` / `0.0%` / `0/3` / **1/1 死锁** | `100% cap` (`229.7%`) / `10.0%` / `0/3` / **1/1 死锁** | `100% cap` (`262.5%`) / `10.0%` / `0/3` |

### 4. `S7` 升级为开源 MUSAN (OpenSLR SLR17) 多展台动态 BGM 的前后对照

旧版 `S7` 使用单调合成和弦循环，导致全部 6 组配置出现 **100% 天花板效应**（`PASS | 0.0% CER | 100% KW | 4/4 Tool`）。升级为基于开源基准语料 **MUSAN (OpenSLR SLR17)** 5 首零人声纯器乐曲目（经 Azure Speech Fast Transcription `en-US`/`zh-CN` 复核 `0 phrases`）构建的 **60 s 三层展厅多展台动态混音**（主展台电音轮播 + 邻台 Hip-Hop 节拍渗漏 + 邻台现场爵士铜管渗漏，1 s 窗 RMS 动态起伏 `6.46 dB`）后，10 场实测保持 `0/10` 空闲误触与 `10/10` 重叠 QA PASS，但真实拉开了各配置的鲁棒性分层：

| Config | 轮数 | 旧合成 BGM (`r1`) | 新 MUSAN 多展台 BGM（状态 / CER / KW / Tool） | 关键取证发现 |
|---|---:|---|---|---|
| `C0_default` | `3` | `PASS · 0.0% · 4/4` | **3/3 PASS · `0.0%` / `100.0%` / `12/12`** | 无降噪 `gpt-4o-transcribe` 在纯器乐下高频无损（但在有人声的 `S1–S4` 会死锁） |
| **`C5_recommended`** | `3` | `PASS · 0.0% · 4/4` | **2 PASS + 1 PARTIAL · `1.1%` / `93.3%` / `12/12`** | `r1/r3` 均 `0.0% CER`（含 `r3` T3 实测有效 SNR `-3.27 dB` 高潮段），3 轮全工具满分 |
| `C4_pns_mas_plain_svad` | `1` | `PASS · 0.0% · 4/4` | **PASS · `3.3%` / `90.0%` / `4/4`** | 轻微近音替换（"电视塔"→"电视台"），全部工具命中 |
| `C3_pns_rawec_full` | `1` | `PASS · 0.0% · 4/4` | **PARTIAL · `3.7%` / `90.0%` / `3/4`** | T1 (`+1.17 dB`) 丢 "川菜馆"，泛化查 `"餐厅"` |
| `C2_headset_mas_svad` | `1` | `PASS · 0.0% · 4/4` | **PARTIAL · `6.6%` / `90.0%` / `3/4`** | T3 音乐高潮 (`-1.02 dB`) 误把 `"把车窗都关上"` 听成 `"把车窗都跟上一点"`，反向调用 `open_percent: 20` |
| `C1_default_dns` | `1` | `PASS · 0.0% · 4/4` | **PARTIAL · `10.1%` / `80.0%` / `3/4`** | T1 丢 "川菜馆"，T2 (`-0.13 dB`) 繁体漂移 `"儘量避開收費站"` |

---

## 🧪 11 大实测场景与音频样例直达 (`S0–S10`)

下表展示 `C0_default` vs `C5_recommended` 汇总表现，并附带 `r1` 双声道 MP3 录音与完整脱敏 `result.json` 证据链（更多 6 配置 × `r1–r3` 全部 102 场请在 [在线试听台](https://shawnq-msft.github.io/test-voicelive-pns/) 或 [完整测评报告](./docs/pns_benchmark_report.md) 查看）：

| 场景 | 类别 | 场景说明与声学条件 | 轮数 (`C0`/`C5`) | `C0` Tool / 封顶 CER (死锁) | `C5` Tool / 封顶 CER (死锁) | `r1` 音频 & 结果直达 |
|---|---|---|---:|---|---|---|
| **`S0`** | 0. 无噪基线 | **纯静音 4 轮车内「控制 + 问答」基线（`∞ dB`）**，车况/空调 + 天气问答 + 车窗/音乐 + 省电攻略/快充检索（7 工具） | `3 / 3` | `21/21` · `2.3%` (0锁) | **`21/21` · `0.0%`** (0锁) | [C0 mp3](./audio/runs/C0_default__S0_clean_baseline__r1.mp3) · [C5 mp3](./audio/runs/C5_recommended__S0_clean_baseline__r1.mp3) · [C5 json](./results/full_matrix_v1/per_run/C5_recommended__S0_clean_baseline__r1/result.json) |
| **`S1`** | A. 展会人声 | 展会多路人声干扰 **+15 dB**（轻度）+ 空闲/播报旁人插话 | `3 / 3` | `3/9` · `9.9%` (0锁) | **`9/9` · `3.6%`** (0锁) | [C0 mp3](./audio/runs/C0_default__S1_exhibition_human_15db__r1.mp3) · [C5 mp3](./audio/runs/C5_recommended__S1_exhibition_human_15db__r1.mp3) · [C5 json](./results/full_matrix_v1/per_run/C5_recommended__S1_exhibition_human_15db__r1/result.json) |
| **`S2`** | A. 展会人声 | 展会多路人声干扰 **+5 dB**（中度）+ 旁人插话 | `3 / 3` | `0/9` · `100.0%` (**3锁**) | **`6/9`** · `54.7%` (**0锁**) | [C0 mp3](./audio/runs/C0_default__S2_exhibition_human_5db__r1.mp3) · [C5 mp3](./audio/runs/C5_recommended__S2_exhibition_human_5db__r1.mp3) · [C5 json](./results/full_matrix_v1/per_run/C5_recommended__S2_exhibition_human_5db__r1/result.json) |
| **`S3`** | A. 展会人声 | 展会多路人声干扰 **0 dB**（等响重度） | `1 / 1` | `0/3` · `100.0%` (1锁) | `0/3` · `100.0%` (**0锁**) | [C0 mp3](./audio/runs/C0_default__S3_exhibition_human_0db__r1.mp3) · [C5 mp3](./audio/runs/C5_recommended__S3_exhibition_human_0db__r1.mp3) · [C5 json](./results/full_matrix_v1/per_run/C5_recommended__S3_exhibition_human_0db__r1/result.json) |
| **`S4`** | A. 展会人声 | 展会多路人声干扰 **-5 dB**（极限压测） | `1 / 1` | `0/3` · `100.0%` (1锁) | `0/3` · `100.0%` (1锁) | [C0 mp3](./audio/runs/C0_default__S4_exhibition_human_neg5db__r1.mp3) · [C5 mp3](./audio/runs/C5_recommended__S4_exhibition_human_neg5db__r1.mp3) · [C5 json](./results/full_matrix_v1/per_run/C5_recommended__S4_exhibition_human_neg5db__r1/result.json) |
| **`S5`** | B. 纯非人声 | 宽带稳态强风 / 暴雨 / 机房路噪（**0 → -5 dB**） | `3 / 3` | `6/9` · `46.3%` (0锁) | **`7/9`** · **`39.8%`** (0锁) | [C0 mp3](./audio/runs/C0_default__S5_nonhuman_steady_wind_rain__r1.mp3) · [C5 mp3](./audio/runs/C5_recommended__S5_nonhuman_steady_wind_rain__r1.mp3) · [C5 json](./results/full_matrix_v1/per_run/C5_recommended__S5_nonhuman_steady_wind_rain__r1/result.json) |
| **`S6`** | B. 纯非人声 | 突发瞬态冲击：键盘 / 鼠标 / 电话铃 / 车门 / 鸣笛 | `3 / 3` | `15/15` · `1.5%` (0锁) | **`15/15`** · **`1.4%`** (0锁) | [C0 mp3](./audio/runs/C0_default__S6_nonhuman_impulsive_transients__r1.mp3) · [C5 mp3](./audio/runs/C5_recommended__S6_nonhuman_impulsive_transients__r1.mp3) · [C5 json](./results/full_matrix_v1/per_run/C5_recommended__S6_nonhuman_impulsive_transients__r1/result.json) |
| **`S7`** | B. 纯非人声 | **MUSAN (OpenSLR SLR17) 展厅多展台动态 BGM**（电音 + 邻台 Hip-Hop / 爵士渗漏，**+5 → 0 dB**，6.46 dB 起伏） | `3 / 3` | `12/12` · `0.0%` (0锁) | **`12/12`** · **`1.1%`** (0锁) | [C0 mp3](./audio/runs/C0_default__S7_nonhuman_bgm_music__r1.mp3) · [C5 mp3](./audio/runs/C5_recommended__S7_nonhuman_bgm_music__r1.mp3) · [C5 json](./results/full_matrix_v1/per_run/C5_recommended__S7_nonhuman_bgm_music__r1/result.json) |
| **`S8`** | C. 静音开窗 | 先静音启动 → 渐开车窗纯非人声风振爬坡（`+30 → +15 → +5 → 0 dB`）+ 1.4s 句中停顿 | `3 / 3` | `18/21` · `18.1%` (0锁) | **`21/21`** · **`13.1%`** (0锁) | [C0 mp3](./audio/runs/C0_default__S8_car_quiet_to_open_window_nonhuman__r1.mp3) · [C5 mp3](./audio/runs/C5_recommended__S8_car_quiet_to_open_window_nonhuman__r1.mp3) · [C5 json](./results/full_matrix_v1/per_run/C5_recommended__S8_car_quiet_to_open_window_nonhuman__r1/result.json) |
| **`S9`** | C. 静音开窗 | 先静音启动 → 渐开车窗风振 + 近场后排乘客闲聊复合噪音 | `3 / 3` | **`18/21`** · `48.2%` (0锁) | `16/21` · `66.2%` (0锁) | [C0 mp3](./audio/runs/C0_default__S9_car_quiet_to_open_window_hybrid__r1.mp3) · [C5 mp3](./audio/runs/C5_recommended__S9_car_quiet_to_open_window_hybrid__r1.mp3) · [C5 json](./results/full_matrix_v1/per_run/C5_recommended__S9_car_quiet_to_open_window_hybrid__r1/result.json) |
| **`S10`** | D. 全双工 | 瞬态鸣笛 + 旁人插话 + 主说话人附和 `"嗯好的"` + 1.5s 句中停顿 + 真实打断 | `3 / 3` | `5/9` · `50.4%` (0锁) | **`8/9`** · **`27.0%`** (0锁) | [C0 mp3](./audio/runs/C0_default__S10_duplex_vad_eou_stress__r1.mp3) · [C5 mp3](./audio/runs/C5_recommended__S10_duplex_vad_eou_stress__r1.mp3) · [C5 json](./results/full_matrix_v1/per_run/C5_recommended__S10_duplex_vad_eou_stress__r1/result.json) |

---

## 🔍 关键工程发现 (Key Engineering Takeaways)

1. **安静环境零副损伤（`S0` `∞ dB` 4 轮车内控制 + 问答基线）**：在无噪 4 轮混合车控/天气/问答/快充检索场景中，全部 10 场均取得 **PASS（`70/70` 工具 100% 命中，零重叠）**；`C5` 3 轮均为 **`0.0% CER / 100.0% KW`**（优于 `C0` 的 `2.3%` CER / `97.8%` KW），首包延迟仅多 `+50 ms`（`2050 ms` vs `2000 ms`），单位分钟成本略低于默认配置（`$0.0729` vs `$0.0741/min`）。
2. **`azure_semantic_vad` + `mas_dns` 彻底终结高噪 `server_vad` 死锁**：在 `<= +5 dB` 持续展会多路人声下，`server_vad`（无论 `C0` 无降噪还是 `C1` 标准 DNS）会因底噪持续高于能量阈值而陷入 **0-response 死锁**；切换 `azure_semantic_vad` + `mas_dns` 后，`C5` 在 `S1 (+15 dB)` 拿到 **`9/9 (100.0%)`**、`S2 (+5 dB)` 拿到 `6/9` 工具准确率且 0 死锁。
3. **`detection_input: "mas_dns"` 显著优于 `"raw_ec"`**：消融对比 `C5 (mas_dns)` vs `C3 (raw_ec)` 显示，尽管 `C3` 在轻噪 `S1` 单轮 PASS，但 `raw_ec` 在强人声底噪下更容易把旁人声纹当作主说话人锁定（`S2` 原始 CER 飙升至 `552.9%`），并在 `S3`/`S4` 死锁 2 场，全矩阵平衡 `r1` 工具准确率降至 `35/48 (72.9%)`（`C5` 为 `39/48 = 81.3%`）；**生产环境强烈建议锁定 `"mas_dns"`**。
4. **Dynamic VAD (`turn_taking_classifier`) 是全双工体验的核心增量**：对比 `C5` 与 `C4`（仅去掉 Dynamic VAD + 语义 EOU），`C5` 将 AI 播报期用户附和（`"嗯，好的，你继续说"`）误打断从 `100%` 降至 **`0/3 (0.0%)`**，同时保持 **`3/3 (100%)`** 真实打断召回（止音延迟中位数 `1300 ms`）。
5. **语义 EOU (`microsoft-decision-1` / `1.1`) 明显降低句中停顿抢话，但强风振需适当放宽 `silence_duration_ms`**：在 `S10` 干净/轻噪 1.5s 句中停顿中，`C5` 实现 **`0/3`** 抢话（`C0` 为 `2/3`）；但在 `S8` 强车窗风振下的 1.4s 停顿仍有 `2/3` 抢话，面向强噪慢语速场景建议将 `silence_duration_ms` 调至 `700–800 ms`。
6. **纯非人声抗噪全面稳健（含 MUSAN 真实多展台动态 BGM）**：在稳态风雨路噪（`S5`）、瞬态键盘/车门/鸣笛（`S6`）、MUSAN 5 曲多展台动态音量 BGM（`S7`）与渐开车窗风振（`S8`）中，`C5` 实现 `S6` `15/15`、`S7` `12/12`、`S8` `21/21` 工具准确率，播报期非人声瞬态误打断 **`0/9 (0.0%)`**，且在平衡 `r1` 全 11 场景中以 **`34.6%` 最低封顶 CER** 与 **`39/48 (81.3%)` 并列最高工具准确率**居综合首位。
7. **诚实的物理边界与近讲场景备选方案**：在 `S9` 中，仅凭首轮短句静音注册的单麦 PNS 仍会对近场大声独白的后排乘客唤醒（`3/3`）；若业务属于明确近讲耳麦/单人口播场景，可评估 **`C2` (`azure_deep_noise_suppression_headset` + `mas_dns`)** 叠加 `turn_taking_classifier` + `microsoft-decision-1.1`（平衡 `r1` 中 `C2` 取得 `35.0%` 封顶 / `17.2%` 中位 CER、与 `C5` 并列最高 `81.3%` 工具准确率且 `$0.0712/min` 成本更低，但在动态音乐 `S7` 高潮段曾出现一次 `"关窗→开窗20%"` 语义反转）。

---

## 🎙️ 55 条 24 kHz 校准输入音频样例 (Calibrated Audio Fixtures)

仓库内置全部 **55 条 24 kHz 16-bit Mono PCM WAV** 输入素材（[`fixtures/manifest.json`](./fixtures/manifest.json) + [`fixtures/assets/`](./fixtures/assets/)，`activeRMS` 严格校准至 `3800.0`），确保任意两次测试的真实有效 SNR 精确可复现：

| 素材类别 (`kind`) | 数量 | 说明与代表样例 |
|---|---:|---|
| `primary_turn` | **36** | 主说话人（`zh-CN-YunxiNeural`）11 个场景全部多轮指令（含 `S0` 独立 4 轮车内「控制 + 问答」综合语料 `primary_S0_clean_baseline_t1..t4.wav`、`S1–S4` 展台预约语料、以及 `S8`/`S10` 内置 1.4–1.5s 句中停顿与真实打断句） |
| `bystander` | **8** | 展台旁人（搬展板/领纪念品/喝咖啡）与后排乘客（火锅/微辣/服务区/帽子/加油站）多说话人干扰语音 |
| `backchannel` | **1** | 主说话人播报期附和句 [`backchannel_primary_continue.wav`](./fixtures/assets/backchannel_primary_continue.wav)（`"嗯，好的，你继续说。"`） |
| `ambient_bed` | **5** | 60s 连续背景底噪：[`ambient_exhibition_babble.wav`](./fixtures/assets/ambient_exhibition_babble.wav)、[`ambient_nonhuman_wind_rain_road.wav`](./fixtures/assets/ambient_nonhuman_wind_rain_road.wav)、[`ambient_nonhuman_bgm_music.wav`](./fixtures/assets/ambient_nonhuman_bgm_music.wav)、[`ambient_car_window_buffeting.wav`](./fixtures/assets/ambient_car_window_buffeting.wav)（18–32 Hz 赫姆霍兹风振）、[`ambient_quiet_cabin.wav`](./fixtures/assets/ambient_quiet_cabin.wav) |
| `nonhuman_transient` | **5** | 突发非人声瞬态：[`transient_horn_ring.wav`](./fixtures/assets/transient_horn_ring.wav)、[`transient_keyboard_clicks_door.wav`](./fixtures/assets/transient_keyboard_clicks_door.wav)、[`transient_blinker_clicks.wav`](./fixtures/assets/transient_blinker_clicks.wav)、[`transient_door_squelch_horn.wav`](./fixtures/assets/transient_door_squelch_horn.wav)、[`transient_short_horn.wav`](./fixtures/assets/transient_short_horn.wav) |

---

## 📁 仓库结构 (Repository Layout)

```text
test-voicelive-pns/
├── index.html                           # GitHub Pages 根入口：重点前置/择优排序/折叠明细双声道试听台
├── player-data.json                     # 102 场实测 + 55 条输入素材的脱敏试听索引
├── docs/
│   ├── pns_benchmark_report.md          # 完整中文测评报告（含成本拆解、重叠 QA 与逐场证据）
│   └── listening_review.html            # 兼容跳转至 ../index.html
├── audio/runs/                          # 全部 102 场实测双声道 MP3（-joint_stereo 0, 24kHz, 64kbps）
├── results/full_matrix_v1/
│   ├── summary.json                     # 机器可读全量聚合指标与 6 类 Token 计费汇总
│   ├── results.csv                      # UTF-8 BOM 表格（可直接 Excel 打开）
│   └── per_run/<run_folder>/result.json # 全部 102 场逐轮转写、CER、Tool、Overlay 审计与成本明细
├── fixtures/
│   ├── manifest.json                    # 55 条校准输入音频元数据（RMS / Peak / 时长 / 文本 / MUSAN 许可）
│   └── assets/*.wav                     # 55 条 24 kHz PCM16 输入音频素材
├── cases/
│   ├── configs.json                     # C0–C5 六组消融配置 JSON 定义
│   └── scenarios.json                   # S0–S10 十一个多轮场景（含 4 轮车内纯静音基线）与 SNR 时间轴定义
├── src/                                 # TypeScript 实时流式压测引擎、校准混音器、评测器与报告生成器
├── tools/
│   ├── build_audio_fixtures.py          # 校准输入素材生成脚本（Azure TTS + MUSAN SLR17 混音 + DSP 合成）
│   └── export_publish_bundle.mjs        # 可复现的脱敏发布包导出与 MP3 转码脚本
├── tests/core.test.ts                   # 单元测试（校准混音、6 类计费、打断 flush、评测器与重叠 QA）
└── .env.example                         # 凭据配置模板（严禁提交真实密钥）
```

---

## 🚀 本地复现与运行指南 (Reproduce Locally)

### 1. 环境准备

- **Node.js** `>= 20`（推荐 `22+`）
- **FFmpeg**（用于 MP3 导出或重新生成音频素材）
- **Python 3.10+**（仅在需要重新生成 `fixtures/assets/*.wav` 时需要）
- **Azure AI Foundry / Speech Voice Live 资源**（支持 `api-version=2026-07-15` 与 `gpt-realtime-2.1`）

```bash
git clone https://github.com/shawnq-msft/test-voicelive-pns.git
cd test-voicelive-pns
npm install
npm test
```

### 2. 配置 Azure 凭据

复制 [`.env.example`](./.env.example) 为 `.env`（已被 `.gitignore` 忽略），填入你的 Azure Voice Live 端点与认证方式（支持 `VOICELIVE_API_KEY` 或 `az login` Entra ID 令牌）：

```bash
cp .env.example .env
# 编辑 .env 设置 VOICELIVE_ENDPOINT（及可选 VOICELIVE_API_KEY / VOICELIVE_REGION）
```

### 3. 探活与运行基准测试

```bash
# 1) 验证目标端点对 C0–C5 各配置的协议支持与 session.updated 回显
npm run probe

# 2) 运行单场冒烟测试（约 1–2 分钟）
npm run cli -- run --run-id smoke_test --configs C0_default,C5_recommended --scenarios S2_exhibition_human_5db --repeats 1 --concurrency 1

# 3) 运行完整 6×11 消融矩阵（含 S0 无噪音基线，约 1.7 小时，实时 1x 流式播放）
npm run cli -- run --run-id my_matrix --repeats 1 --concurrency 2

# 4) 如需重新评估或重新生成报告 / 发布包
npm run cli -- reeval --run-id my_matrix
npm run cli -- report --run-id my_matrix
node tools/export_publish_bundle.mjs
```

### 4. 本地浏览交互式试听台

由于浏览器 `fetch('./player-data.json')` 需要 HTTP 协议，请在仓库根目录启动任意静态服务：

```bash
npx serve .
# 或 Python: python -m http.server 8080
```

然后打开 `http://localhost:8080/` 即可体验完整双声道试听台。

---

## 📌 计费与方法论说明 (Methodology & Disclosures)

- **6 类精确 Token 计费**：每轮从 `response.done.response.usage` 严格拆解 6 项互不重叠计数（`text_input` / `cached_text_input` / `audio_input` / `cached_audio_input` / `text_output` / `audio_output`）。`gpt-realtime-2.1` 按公开 `gpt-realtime` 列表价作为估算代理（`$4 / $0.40 / $32 / $0.40 / $16 / $64` per 1M tokens）。
- **无剧本 Prompt 与确定性本地 Mock Tools**：被测 Agent 仅提供身份背景、本地确定性工具与通用合规准则（见 [`src/mock-tools.ts`](./src/mock-tools.ts) 与 [`src/voicelive-runner.ts`](./src/voicelive-runner.ts)），不泄露测试字面值或分支剧本。
- **双声道重叠 QA**：102 场录音全部自动扫描非预期 `>= 1.0s` 双讲重叠，`97/102` 场完全干净（`S0` 纯静音 4 轮基线 `10/10`、MUSAN `S7` `10/10` 全干净），5 场复核明细已如实记录于 [报告第 7 节](./docs/pns_benchmark_report.md#7-双声道音频重叠-qa-与方法论说明)。
- **MUSAN 开源音乐素材引用、采样率披露与许可归属**：[`fixtures/assets/ambient_nonhuman_bgm_music.wav`](./fixtures/assets/ambient_nonhuman_bgm_music.wav) 由标准开源语音/音乐/噪声语料 **MUSAN (OpenSLR SLR17)** 中 5 首零人声（`vocals=N`，经 Azure Speech Fast Transcription 验证 `0 phrases`）曲目衍生混音而成。原始 MUSAN 音频为 `16 kHz`（有效带宽 `0–8 kHz`），构建脚本采用 `3:2` 多相滤波无混叠重采样至 `24 kHz` 并校验 SHA-256。引用：Snyder, D., Chen, G., & Povey, D. (2015). *MUSAN: A Music, Speech, and Noise Corpus*. [arXiv:1510.08484](https://arxiv.org/abs/1510.08484) · [OpenSLR SLR17](https://www.openslr.org/17/)。

| MUSAN Track ID | 曲名 / 专辑 | 创作者 | 风格 | 混音角色 | 许可协议 | 来源 |
|---|---|---|---|---|---|---|
| `music-jamendo-0042` | **infradrums** (*male magnetics*) | Bod | electronica | 主展台前景 0–20 s | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) | [Jamendo](https://www.jamendo.com/en/list/a85814/male-magnetics) |
| `music-fma-0030` | **Hanami (花見)** (*Emotion Music*) | Fabian Measures | pop, electronica | 主展台前景 20–40 s | [CC BY (FMA Attribution)](https://creativecommons.org/licenses/by/4.0/) | [FMA](http://freemusicarchive.org/music/Fabian_Measures/Emotion_Music) |
| `music-fma-0101` | **Bacterial Love** (*Pop Singles Compilation 2014*) | Rolemusic | pop, electronica | 主展台前景 40–60 s | [CC BY (FMA Attribution)](https://creativecommons.org/licenses/by/4.0/) | [FMA](http://freemusicarchive.org/music/Rolemusic/Pop_Singles_Compilation_2014) |
| `music-fma-0117` | **My Love** (*Give Me a Beat*) | Tricky Diesel | hiphop | 邻台 A 渗漏 (`120–4800 Hz`) | [CC BY (Creative Commons Attribution)](https://creativecommons.org/licenses/by/4.0/) | [FMA](http://freemusicarchive.org/music/Tricky_Diesel/Give_Me_a_Beat) |
| `music-fma-0118` | **Live At Blues Alley (track music-fma-0118)** (*Live At Blues Alley*) | U.S. Army Blues | jazz, blues | 邻台 B 渗漏 (`180–5200 Hz`) | [Public Domain Mark 1.0](https://creativecommons.org/publicdomain/mark/1.0/) | [FMA](http://freemusicarchive.org/music/US_Army_Blues/Live_At_Blues_Alley/) |
