# Azure Voice Live 降噪（PNS / DNS）、动态 VAD 与语义 EOU 基准测试

> **98-run real-time (`1×`) benchmark** evaluating Azure AI Speech Voice Live **Personal Noise Suppression (`azure_personal_noise_suppression`)**, **Dynamic VAD (`speech_start_detection` + `turn_taking_classifier`)**, and **Semantic EOU (`microsoft-decision-1`)** across a noise-free clean baseline (`∞ dB`), human exhibition babble (`+15` to `-5 dB`), non-human steady/impulsive/BGM noise, quiet-start car-window noise ramps, and full-duplex barge-in / pause stress tests.

[![Live Interactive Stereo Player](https://img.shields.io/badge/Live%20Player-GitHub%20Pages%20(%E5%8F%8C%E5%A3%B0%E9%81%93%E8%AF%95%E5%90%AC%E5%8F%B0)-0284c7?style=for-the-badge)](https://shawnq-msft.github.io/test-voicelive-pns/)
[![Full Chinese Report](https://img.shields.io/badge/Report-%E5%AE%8C%E6%95%B4%E4%B8%AD%E6%96%87%E6%B5%8B%E8%AF%84%E6%8A%A5%E5%91%8A-16a34a?style=for-the-badge)](./docs/pns_benchmark_report.md)
[![Results CSV](https://img.shields.io/badge/Data-98%20Runs%20CSV%20%2F%20JSON-6366f1?style=for-the-badge)](./results/full_matrix_v1/results.csv)

---

## 🎧 在线交互式双声道试听台 (Interactive Stereo Listening Player)

直接在浏览器在线试听全部 **98 场实测双声道对话录音** 与 **51 条 24 kHz 校准输入音频样例**（支持 Web Audio API **左声道 AI 输出 / 右声道校准带噪输入独立静音切换**、`C0_default` vs `C5_recommended` 同步对比、逐轮转写 / CER / Tool 调用 / 费用拆解）：

- **主试听台入口**：[https://shawnq-msft.github.io/test-voicelive-pns/](https://shawnq-msft.github.io/test-voicelive-pns/)
- **一键直达关键对比样例**：
  - 🫧 **无噪音纯净基线（`S0` `∞ dB`：`C5` 3/3 轮 `0.0% CER / 100% KW` 零副损伤 vs `C0` `2.0% CER`）**：[打开 `S0` 对比](https://shawnq-msft.github.io/test-voicelive-pns/#scenario=S0&mode=head2head&rep=1)
  - 🔥 **展会 +5 dB 人声干扰（`S2`：`C0` 3/3 零响应死锁 vs `C5` 存活并完成 6/9 工具调用）**：[打开 `S2` 对比](https://shawnq-msft.github.io/test-voicelive-pns/#scenario=S2&mode=head2head&rep=1)
  - ⚡ **全双工压测（`S10`：附和 `"嗯好的"` 0/3 误打断 + 1.5s 停顿 0/3 抢话 + 100% 真打断）**：[打开 `S10` 对比](https://shawnq-msft.github.io/test-voicelive-pns/#scenario=S10&mode=head2head&rep=1)
  - 🚗 **先静音启动 → 渐开车窗强风振（`S8`：`C5` 21/21 满分工具准确率 vs `C0` 18/21）**：[打开 `S8` 对比](https://shawnq-msft.github.io/test-voicelive-pns/#scenario=S8&mode=head2head&rep=1)
  - 🌧️ **纯非人声：0 → -5 dB 宽带狂风/暴雨/路噪（`S5`：`C5` 7/9 vs `C0` 6/9）**：[打开 `S5` 对比](https://shawnq-msft.github.io/test-voicelive-pns/#scenario=S5&mode=head2head&rep=1)
  - ⌨️ **纯非人声：键盘/鼠标/铃声/车门/鸣笛瞬态冲击（`S6`：0/9 误打断 + 15/15 工具准确率）**：[打开 `S6` 对比](https://shawnq-msft.github.io/test-voicelive-pns/#scenario=S6&mode=head2head&rep=1)
  - 🧩 **边界场景：开窗风噪 + 近场后排乘客独白（`S9`：单麦 PNS 真实物理边界）**：[打开 `S9` 对比](https://shawnq-msft.github.io/test-voicelive-pns/#scenario=S9&mode=head2head&rep=1)
  - 🎙️ **全部 51 条 24 kHz 校准输入素材（主说话人 / 旁人 / 展台与车内底噪 / 非人声瞬态）**：[试听 51 条输入音频](https://shawnq-msft.github.io/test-voicelive-pns/#tab=fixtures)

> **声道说明**：全部 98 场 MP3 均采用 `-joint_stereo 0` 严格分离编码（24 kHz, 64 kbps, 2 ch）：**左声道 (L) = Agent 可听输出**（含打断立即 flush），**右声道 (R) = 实际送入 Voice Live 的校准输入音频**。

---

## 🎯 测试环境与重点对比配置

- **Region / API Version**: `eastus2` / `2026-07-15`
- **Model / Agent Voice**: `gpt-realtime-2.1` / `zh-CN-XiaoxiaoMultilingualNeural` (`@azure/ai-voicelive@1.0.0-beta.4`)
- **测试规模**: **98 次** 严格 `1×` 实时多轮对话（**0 次**基础设施错误，总时长 `179.78 min`，列表价总计 **`$9.5225`**，总加权 **`$0.0530/min`**）
  - **严格平衡 6×11 消融矩阵 (`r1`)**: 6 组配置 × 11 个场景（含 `S0` 无噪音基线）= `66` 场
  - **重点场景 3 轮稳定性复测 (`r2–r3`)**: `C0_default` vs `C5_recommended` 在 8 个核心场景（`S0, S1, S2, S5, S6, S8, S9, S10`）各补跑 2 轮 = `32` 场（合并 `r1–r3` 每配置 `n = 24` 场，共 `48` 场）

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
    "end_of_utterance_detection": { "model": "microsoft-decision-1" }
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

> **协议约束透明披露**：Voice Live `2026-07-15` 服务端要求 `azure-speech-streaming` 必须搭配 `azure_semantic_vad*`（使用 `server_vad` 会返回 `streaming_transcription_requires_local_vad`），因此 `C0_default` / `C1_default_dns`（使用 `server_vad`）采用默认 `gpt-4o-transcribe` (`language: "zh"`)，其余 `azure_semantic_vad` 配置均统一使用 `azure-speech-streaming` (`language: "zh-CN"`)。详见 [cases/configs.json](./cases/configs.json)。

---

## 📊 核心结果总览 (Key Benchmark Results)

### 1. 推荐配置 (`C5_recommended`) vs 默认配置 (`C0_default`) — 核心 8 场景 3 轮稳定性汇总 (`r1–r3`, `n = 24` / 配置)

| 核心指标 | `C0_default` (默认配置, `n=24`) | `C5_recommended` (推荐配置, `n=24`) | 差异 (`C5 − C0`) |
|---|---:|---:|---|
| **零响应死锁场次 (0-response / `$0`)** | `3/24` (`S2` 3/3 死锁) | **`0/24`** | **-3 场（彻底消除 +5 dB 死锁）** |
| **业务 Tool 调用与槽位准确率** | `70/102` (`68.6%`) | **`88/102` (`86.3%`)** | **`+17.6 pp`** |
| **核心槽位/关键词召回率** | `69.4%` | **`80.7%`** | **`+11.2 pp`** |
| **封顶平均 CER (`min(CER,100%)`) / 中位 CER** | `33.8%` / `19.5%` | **`26.1%` / `20.2%`** | **`-7.8 pp`**（均含 `S0` 无噪基线） |
| **播报期主说话人附和 (`"嗯，好的，你继续说"`) 误打断** | `3/3` (`100.0%`) | **`0/3` (`0.0%`)** | **`-100.0 pp`（完全免疫）** |
| **播报期纯非人声瞬态噪音误打断** | `0/9` (`0.0%`) | **`0/9` (`0.0%`)** | `0.0 pp` |
| **真实用户打断召回率（止音延迟中位数）** | `1/3` (`33.3%`, `400 ms`) | **`3/3` (`100.0%`, `1300 ms`)** | **`+66.7 pp`** |
| **EOU 句中停顿 (`1.4–1.5s`) 过早抢话** | `4/9` (`44.4%`, `S10: 2/3`) | **`2/9` (`22.2%`, `S10: 0/3`)** | **`-22.2 pp`（`S10` 降为 0）** |
| **空闲期误触发（旁人/瞬态）** | `3/15` (`20.0%`) | `4/15` (`26.7%`) | `+6.7 pp` |
| **首包 AI 音频延迟中位数** | `1700 ms` | `2200 ms` | `+500 ms`（安静环境仅 `+200 ms`） |
| **有效对话单价 / 含死锁总加权单价 (USD/min)** | `$0.0668` / `$0.0448` | **`$0.0812`** / `$0.0812` | 剔除 `$0` 死锁后 `C5` 仅高 `+$0.0144/min` |

> **关于 Deadlock / Survivorship Bias**：`C0_default` 在 `S2 (+5 dB)` 连续 3 轮全部进入 **0-response 死锁**（`server_vad` 被连续展会人声底噪卡住无法判停，整场 0 转写、0 Tool、`$0`、空等超时）。本报告严格区分**含死锁加权均值**与**剔除 `$0` 死锁后的有效对话单价**，并同时报告**封顶平均 CER** 与**中位 CER**。

### 2. 六组消融配置全景对比（严格平衡 `r1` 6×11 = 66 场）

| Config | 降噪 / Detection Input / VAD / EOU 组合 | 死锁 | Tool 准确率 | 封顶 CER (中位) | 关键词召回 | 附和误打断 | 真打断 | EOU 抢话 | 有效单价 (`USD/min`) |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `C0_default` | 无降噪 + `server_vad` + `gpt-4o-transcribe` | `3/11` | `26/44 (59.1%)` | `44.9% (43.9%)` | `58.9%` | `1/1` | `0/1` | `2/3` | `$0.0699` |
| `C1_default_dns` | `azure_deep_noise_suppression` + `server_vad` | `3/11` | `32/44 (72.7%)` | `43.6% (30.3%)` | `58.0%` | `1/1` | `1/1` | `2/3` | `$0.0749` |
| `C2_headset_mas_svad` | `azure_deep_noise_suppression_headset` (`mas_dns`) + 普通 `semantic_vad` | **`0/11`** | **`35/44 (79.5%)`** | **`32.8% (7.2%)`** | **`72.8%`** | `1/1` | `1/1` | **`0/3`** | **`$0.0682`** |
| `C3_pns_rawec_full` | `PNS (raw_ec)` + Dynamic VAD + `microsoft-decision-1` | `2/11` | `32/44 (72.7%)` | `40.8% (31.6%)` *(原始 138.7%)* | `69.8%` | **`0/1`** | `1/1` | `1/3` | `$0.0768` |
| `C4_pns_mas_plain_svad` | `PNS (mas_dns)` + 普通 `semantic_vad`（无 Dynamic VAD/EOU） | **`0/11`** | `33/44 (75.0%)` | `40.3% (31.6%)` | `70.9%` | `1/1` | `1/1` | `2/3` | `$0.0707` |
| **`C5_recommended`** | **`PNS (mas_dns)` + Dynamic VAD + `microsoft-decision-1` + Streaming ASR** | `1/11` *(`S4` -5dB)* | **`34/44 (77.3%)`** | **`34.6% (28.3%)`** | `68.1%` | **`0/1`** | **`1/1`** | `1/3` | `$0.0812` |

### 3. 无噪音纯净基线（`S0`）与同源语音 `∞ dB → -5 dB` 退化轨迹

`S0_clean_baseline` 与 `S1`–`S4` 复用**完全相同**的 3 轮主说话人 WAV（零背景底噪、零旁人、零瞬态），用于检验 PNS 在安静环境是否造成语音损伤，并锚定完整信噪比退化曲线：

| 场景 (有效 SNR) | `C0_default` 封顶 CER / KW / Tool / 死锁 | `C5_recommended` 封顶 CER / KW / Tool / 死锁 | `C2_headset` (`r1`) CER / KW / Tool |
|---|---|---|---|
| **`S0_clean_baseline` (`∞ dB`, 3 轮)** | `2.0%` / `90.0%` / `8/9` / `0/3` | **`0.0%` / `100.0%`** / `7/9`\* / `0/3` | **`0.0%` / `100.0%`** / `2/3`\* |
| **`S1` 展会人声 (`+15 dB`, 3 轮)** | `4.1%` / `100.0%` / `0/9` / `0/3` | **`6.5%` / `100.0%` / `8/9`** / `0/3` | **`0.0%` / `100.0%` / `3/3`** |
| **`S2` 展会人声 (`+5 dB`, 3 轮)** | `100.0%` / `0.0%` / `0/9` / **3/3 死锁** | **`54.7%` / `53.3%` / `6/9` / `0/3`** | `63.3%` / `60.0%` / `3/3` |
| **`S3` 展会人声 (`0 dB`, `r1`)** | `100.0%` / `0.0%` / `0/3` / **1/1 死锁** | `100% cap` (`122.2%`) / `10.0%` / `0/3` / `0/1` | `100% cap` (`123.8%`) / `20.0%` / `0/3` |
| **`S4` 展会人声 (`-5 dB`, `r1`)** | `100.0%` / `0.0%` / `0/3` / **1/1 死锁** | `100% cap` (`229.7%`) / `10.0%` / `0/3` / **1/1 死锁** | `100% cap` (`262.5%`) / `10.0%` / `0/3` |

> \* **`S0` `Tool=2/3` 逐轮取证**：所有 `S0` 的 `C2/C3/C4/C5` 运行（6/6）在全部 18 个轮次均为 **literal `0.0% CER / 100% KW`**（`C0`/`C1` 在 T1 稳定将 `"语音方案"` 误识为 `"云方案"`）。`C0 r1`、`C2/C4 r1`、`C5 r1/r3` 的 `2/3` 均是因为 `gpt-realtime-2.1` 在 T3 准确识别 `"陈 / 15:30 / 13800138000"` 后主动追问了一句称呼/信息二次确认，而固定 3 轮预录音频没有第 4 轮应答。在纯净语音下，`C5` 相比 `C0` 仅增加 `+200 ms` 首包延迟（`2000 ms` vs `1800 ms`），单位分钟成本反而更低（`$0.0666/min` vs `$0.0725/min`）。

---

## 🧪 11 大实测场景与音频样例直达 (`S0–S10`)

下表展示 `C0_default` vs `C5_recommended` 汇总表现，并附带 `r1` 双声道 MP3 录音与完整脱敏 `result.json` 证据链（更多 6 配置 × `r1–r3` 全部 98 场请在 [在线试听台](https://shawnq-msft.github.io/test-voicelive-pns/) 或 [完整测评报告](./docs/pns_benchmark_report.md) 查看）：

| 场景 | 类别 | 场景说明与声学条件 | 轮数 (`C0`/`C5`) | `C0` Tool / 封顶 CER (死锁) | `C5` Tool / 封顶 CER (死锁) | `r1` 音频 & 结果直达 |
|---|---|---|---:|---|---|---|
| **`S0`** | 0. 无噪基线 | **无噪音纯净基线（`∞ dB`）**，与 `S1`–`S4` 同源 3 轮指令，零背景/零旁人 | `3 / 3` | `8/9` · `2.0%` (0锁) | `7/9`\* · **`0.0%`** (0锁) | [C0 mp3](./audio/runs/C0_default__S0_clean_baseline__r1.mp3) · [C5 mp3](./audio/runs/C5_recommended__S0_clean_baseline__r1.mp3) · [C5 json](./results/full_matrix_v1/per_run/C5_recommended__S0_clean_baseline__r1/result.json) |
| **`S1`** | A. 展会人声 | 展会多路人声干扰 **+15 dB**（轻度）+ 空闲/播报旁人插话 | `3 / 3` | `0/9` · `4.1%` (0锁) | **`8/9`** · `6.5%` (0锁) | [C0 mp3](./audio/runs/C0_default__S1_exhibition_human_15db__r1.mp3) · [C5 mp3](./audio/runs/C5_recommended__S1_exhibition_human_15db__r1.mp3) · [C5 json](./results/full_matrix_v1/per_run/C5_recommended__S1_exhibition_human_15db__r1/result.json) |
| **`S2`** | A. 展会人声 | 展会多路人声干扰 **+5 dB**（中度）+ 旁人插话 | `3 / 3` | `0/9` · `100.0%` (**3锁**) | **`6/9`** · `54.7%` (**0锁**) | [C0 mp3](./audio/runs/C0_default__S2_exhibition_human_5db__r1.mp3) · [C5 mp3](./audio/runs/C5_recommended__S2_exhibition_human_5db__r1.mp3) · [C5 json](./results/full_matrix_v1/per_run/C5_recommended__S2_exhibition_human_5db__r1/result.json) |
| **`S3`** | A. 展会人声 | 展会多路人声干扰 **0 dB**（等响重度） | `1 / 1` | `0/3` · `100.0%` (1锁) | `0/3` · `100.0%` (**0锁**) | [C0 mp3](./audio/runs/C0_default__S3_exhibition_human_0db__r1.mp3) · [C5 mp3](./audio/runs/C5_recommended__S3_exhibition_human_0db__r1.mp3) · [C5 json](./results/full_matrix_v1/per_run/C5_recommended__S3_exhibition_human_0db__r1/result.json) |
| **`S4`** | A. 展会人声 | 展会多路人声干扰 **-5 dB**（极限压测） | `1 / 1` | `0/3` · `100.0%` (1锁) | `0/3` · `100.0%` (1锁) | [C0 mp3](./audio/runs/C0_default__S4_exhibition_human_neg5db__r1.mp3) · [C5 mp3](./audio/runs/C5_recommended__S4_exhibition_human_neg5db__r1.mp3) · [C5 json](./results/full_matrix_v1/per_run/C5_recommended__S4_exhibition_human_neg5db__r1/result.json) |
| **`S5`** | B. 纯非人声 | 宽带稳态强风 / 暴雨 / 机房路噪（**0 → -5 dB**） | `3 / 3` | `6/9` · `46.3%` (0锁) | **`7/9`** · **`39.8%`** (0锁) | [C0 mp3](./audio/runs/C0_default__S5_nonhuman_steady_wind_rain__r1.mp3) · [C5 mp3](./audio/runs/C5_recommended__S5_nonhuman_steady_wind_rain__r1.mp3) · [C5 json](./results/full_matrix_v1/per_run/C5_recommended__S5_nonhuman_steady_wind_rain__r1/result.json) |
| **`S6`** | B. 纯非人声 | 突发瞬态冲击：键盘 / 鼠标 / 电话铃 / 车门 / 鸣笛 | `3 / 3` | `15/15` · `1.5%` (0锁) | **`15/15`** · **`1.4%`** (0锁) | [C0 mp3](./audio/runs/C0_default__S6_nonhuman_impulsive_transients__r1.mp3) · [C5 mp3](./audio/runs/C5_recommended__S6_nonhuman_impulsive_transients__r1.mp3) · [C5 json](./results/full_matrix_v1/per_run/C5_recommended__S6_nonhuman_impulsive_transients__r1/result.json) |
| **`S7`** | B. 纯非人声 | 车载 / 展台持续纯音乐背景 BGM（**+5 → 0 dB**） | `1 / 1` | `4/4` · `0.0%` (0锁) | **`4/4`** · **`0.0%`** (0锁) | [C0 mp3](./audio/runs/C0_default__S7_nonhuman_bgm_music__r1.mp3) · [C5 mp3](./audio/runs/C5_recommended__S7_nonhuman_bgm_music__r1.mp3) · [C5 json](./results/full_matrix_v1/per_run/C5_recommended__S7_nonhuman_bgm_music__r1/result.json) |
| **`S8`** | C. 静音开窗 | 先静音启动 → 渐开车窗纯非人声风振爬坡（`+30 → +15 → +5 → 0 dB`）+ 1.4s 句中停顿 | `3 / 3` | `18/21` · `18.1%` (0锁) | **`21/21`** · **`13.1%`** (0锁) | [C0 mp3](./audio/runs/C0_default__S8_car_quiet_to_open_window_nonhuman__r1.mp3) · [C5 mp3](./audio/runs/C5_recommended__S8_car_quiet_to_open_window_nonhuman__r1.mp3) · [C5 json](./results/full_matrix_v1/per_run/C5_recommended__S8_car_quiet_to_open_window_nonhuman__r1/result.json) |
| **`S9`** | C. 静音开窗 | 先静音启动 → 渐开车窗风振 + 近场后排乘客闲聊复合噪音 | `3 / 3` | **`18/21`** · `48.2%` (0锁) | `16/21` · `66.2%` (0锁) | [C0 mp3](./audio/runs/C0_default__S9_car_quiet_to_open_window_hybrid__r1.mp3) · [C5 mp3](./audio/runs/C5_recommended__S9_car_quiet_to_open_window_hybrid__r1.mp3) · [C5 json](./results/full_matrix_v1/per_run/C5_recommended__S9_car_quiet_to_open_window_hybrid__r1/result.json) |
| **`S10`** | D. 全双工 | 瞬态鸣笛 + 旁人插话 + 主说话人附和 `"嗯好的"` + 1.5s 句中停顿 + 真实打断 | `3 / 3` | `5/9` · `50.4%` (0锁) | **`8/9`** · **`27.0%`** (0锁) | [C0 mp3](./audio/runs/C0_default__S10_duplex_vad_eou_stress__r1.mp3) · [C5 mp3](./audio/runs/C5_recommended__S10_duplex_vad_eou_stress__r1.mp3) · [C5 json](./results/full_matrix_v1/per_run/C5_recommended__S10_duplex_vad_eou_stress__r1/result.json) |

---

## 🔍 关键工程发现 (Key Engineering Takeaways)

1. **安静环境零副损伤（`S0` `∞ dB` Clean Baseline）**：在完全无噪环境下，所有启用 `azure-speech-streaming` + `mas_dns`/`raw_ec` 的配置（`C2/C3/C4/C5`）全量取得 **`0.0% CER / 100.0% 关键词召回`**（优于 `C0` 的 `2.0%` 与 `C1` 的 `2.9%`），证明 PNS/Headset 在纯净语音下无音质损伤；`C5` 首包延迟仅多 `+200 ms`（`2000 ms` vs `1800 ms`），单位分钟成本无额外惩罚（`$0.0666` vs `$0.0725/min`）。
2. **`azure_semantic_vad` + `mas_dns` 彻底终结高噪 `server_vad` 死锁**：在 `<= +5 dB` 持续展会多路人声下，`server_vad`（无论 `C0` 无降噪还是 `C1` 标准 DNS）会因底噪持续高于能量阈值而陷入 **0-response 死锁**；切换 `azure_semantic_vad` + `mas_dns` 后，`C5` 在 `S1 (+15 dB)` 拿到 `8/9`、`S2 (+5 dB)` 拿到 `6/9` 工具准确率且 0 死锁。
3. **`detection_input: "mas_dns"` 显著优于 `"raw_ec"`**：消融对比 `C5 (mas_dns)` vs `C3 (raw_ec)` 显示，`raw_ec` 在强人声底噪下更容易把旁人声纹当作主说话人锁定（`S2` 原始 CER 飙升至 `552.9%`），并在 `S3`/`S4` 死锁 2 场；**生产环境强烈建议锁定 `"mas_dns"`**。
4. **Dynamic VAD (`turn_taking_classifier`) 是全双工体验的核心增量**：对比 `C5` 与 `C4`（仅去掉 Dynamic VAD + Decision-1），`C5` 将 AI 播报期用户附和（`"嗯，好的，你继续说"`）误打断从 `100%` 降至 **`0/3 (0.0%)`**，同时保持 **`3/3 (100%)`** 真实打断召回（止音延迟中位数 `1300 ms`）。
5. **`microsoft-decision-1` 语义 EOU 明显降低句中停顿抢话，但强风振需适当放宽 `silence_duration_ms`**：在 `S10` 干净/轻噪 1.5s 句中停顿中，`C5` 实现 **`0/3`** 抢话（`C0` 为 `2/3`）；但在 `S8` 强车窗风振下的 1.4s 停顿仍有 `2/3` 抢话，面向强噪慢语速场景建议将 `silence_duration_ms` 调至 `700–800 ms`。
6. **纯非人声抗噪全面稳健**：在稳态风雨路噪（`S5`）、瞬态键盘/车门/鸣笛（`S6`）、纯音乐 BGM（`S7`）与渐开车窗风振（`S8`）中，`C5` 实现 `S6` `15/15`、`S7` `4/4`、`S8` `21/21` 工具准确率，播报期非人声瞬态误打断 **`0/9 (0.0%)`**。
7. **诚实的物理边界与近讲场景备选方案**：在 `S9` 中，仅凭首轮短句静音注册的单麦 PNS 仍会对近场大声独白的后排乘客唤醒（`3/3`）；若业务属于明确近讲耳麦/单人口播场景，可评估 **`C2` (`azure_deep_noise_suppression_headset` + `mas_dns`)** 叠加 `turn_taking_classifier` + `microsoft-decision-1`（平衡 `r1` 中 `C2` 达到最高 `79.5%` 工具准确率与最低 `7.2%` 中位 CER）。

---

## 🎙️ 51 条 24 kHz 校准输入音频样例 (Calibrated Audio Fixtures)

仓库内置全部 **51 条 24 kHz 16-bit Mono PCM WAV** 输入素材（[`fixtures/manifest.json`](./fixtures/manifest.json) + [`fixtures/assets/`](./fixtures/assets/)，`activeRMS` 严格校准至 `3800.0`），确保任意两次测试的真实有效 SNR 精确可复现：

| 素材类别 (`kind`) | 数量 | 说明与代表样例 |
|---|---:|---|
| `primary_turn` | **32** | 主说话人（`zh-CN-YunxiNeural`）11 个场景全部多轮指令（`S0` 与 `S1–S4` 共享同源 3 轮语音），含 `S8`/`S10` 内置 1.4–1.5s 句中停顿与真实打断句 |
| `bystander` | **8** | 展台旁人（搬展板/领纪念品/喝咖啡）与后排乘客（火锅/微辣/服务区/帽子/加油站）多说话人干扰语音 |
| `backchannel` | **1** | 主说话人播报期附和句 [`backchannel_primary_continue.wav`](./fixtures/assets/backchannel_primary_continue.wav)（`"嗯，好的，你继续说。"`） |
| `ambient_bed` | **5** | 60s 连续背景底噪：[`ambient_exhibition_babble.wav`](./fixtures/assets/ambient_exhibition_babble.wav)、[`ambient_nonhuman_wind_rain_road.wav`](./fixtures/assets/ambient_nonhuman_wind_rain_road.wav)、[`ambient_nonhuman_bgm_music.wav`](./fixtures/assets/ambient_nonhuman_bgm_music.wav)、[`ambient_car_window_buffeting.wav`](./fixtures/assets/ambient_car_window_buffeting.wav)（18–32 Hz 赫姆霍兹风振）、[`ambient_quiet_cabin.wav`](./fixtures/assets/ambient_quiet_cabin.wav) |
| `nonhuman_transient` | **5** | 突发非人声瞬态：[`transient_horn_ring.wav`](./fixtures/assets/transient_horn_ring.wav)、[`transient_keyboard_clicks_door.wav`](./fixtures/assets/transient_keyboard_clicks_door.wav)、[`transient_blinker_clicks.wav`](./fixtures/assets/transient_blinker_clicks.wav)、[`transient_door_squelch_horn.wav`](./fixtures/assets/transient_door_squelch_horn.wav)、[`transient_short_horn.wav`](./fixtures/assets/transient_short_horn.wav) |

---

## 📁 仓库结构 (Repository Layout)

```text
test-voicelive-pns/
├── index.html                           # GitHub Pages 根入口：零依赖交互式双声道试听台
├── player-data.json                     # 98 场实测 + 51 条输入素材的脱敏试听索引
├── docs/
│   ├── pns_benchmark_report.md          # 完整中文测评报告（含成本拆解、重叠 QA 与逐场证据）
│   └── listening_review.html            # 兼容跳转至 ../index.html
├── audio/runs/                          # 全部 98 场实测双声道 MP3（-joint_stereo 0, 24kHz, 64kbps）
├── results/full_matrix_v1/
│   ├── summary.json                     # 机器可读全量聚合指标与 6 类 Token 计费汇总
│   ├── results.csv                      # UTF-8 BOM 表格（可直接 Excel 打开）
│   └── per_run/<run_folder>/result.json # 全部 98 场逐轮转写、CER、Tool、Overlay 审计与成本明细
├── fixtures/
│   ├── manifest.json                    # 51 条校准输入音频元数据（RMS / Peak / 时长 / 文本）
│   └── assets/*.wav                     # 51 条 24 kHz PCM16 输入音频素材
├── cases/
│   ├── configs.json                     # C0–C5 六组消融配置 JSON 定义
│   └── scenarios.json                   # S0–S10 十一个多轮场景（含无噪基线）与 SNR 时间轴定义
├── src/                                 # TypeScript 实时流式压测引擎、校准混音器、评测器与报告生成器
├── tools/
│   ├── build_audio_fixtures.py          # 校准输入素材生成脚本（Azure TTS + DSP 合成兜底）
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
- **双声道重叠 QA**：98 场录音全部自动扫描非预期 `>= 1.0s` 双讲重叠，`94/98` 场完全干净（`S0` 无噪音基线 `10/10` 全干净），4 场复核明细已如实记录于 [报告第 7 节](./docs/pns_benchmark_report.md#7-双声道音频重叠-qa-与方法论说明)。
