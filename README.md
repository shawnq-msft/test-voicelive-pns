# Azure Voice Live 降噪（PNS / DNS）、动态 VAD 与语义 EOU 基准测试

> **102-run real-time (`1×`) benchmark** evaluating Azure AI Speech Voice Live **Personal Noise Suppression (`azure_personal_noise_suppression`)**, **Dynamic VAD (`speech_start_detection` + `turn_taking_classifier`)**, and **Semantic EOU (`microsoft-decision-1` / `microsoft-decision-1.1`)** across a **4-turn noise-free in-car Control + Q&A baseline (`S0`, `∞ dB`)**, human exhibition babble (`+15` to `-5 dB`), non-human steady/impulsive noise and an open-source **MUSAN (OpenSLR SLR17)** multi-booth dynamic-volume exhibition BGM mix, quiet-start car-window noise ramps, and full-duplex barge-in / pause stress tests.

[![Live Interactive Stereo Player](https://img.shields.io/badge/Live%20Player-GitHub%20Pages%20(%E5%8F%8C%E5%A3%B0%E9%81%93%E8%AF%95%E5%90%AC%E5%8F%B0)-0284c7?style=for-the-badge)](https://shawnq-msft.github.io/test-voicelive-pns/)
[![Full Chinese Report](https://img.shields.io/badge/Report-%E5%AE%8C%E6%95%B4%E4%B8%AD%E6%96%87%E6%B5%8B%E8%AF%84%E6%8A%A5%E5%91%8A-16a34a?style=for-the-badge)](./docs/pns_benchmark_report.md)
[![Results CSV](https://img.shields.io/badge/Data-102%20Runs%20CSV%20%2F%20JSON-6366f1?style=for-the-badge)](./results/full_matrix_v1/results.csv)

## ZH VAD

**中文复测：两项改动都没能阻止助手接话。** 主驾和乘客分别问同伴“小李”背包是不是他的，助手在 **18/18** 次侧聊中都开口了；开窗风噪下，乘客聊晚饭时助手也接话 **9/9** 次。三组在这两项上没有差异。侧聊之后，主驾真正发给助手的 **18/18** 条指令均得到处理。

[定位试听](https://shawnq-msft.github.io/test-voicelive-pns/#foldZh) · [12 场双声道录音](./audio/zh/) · [39 个空闲窗口 CSV](./results/zh/idle.csv) · [逐场、逐轮结果 JSON](./results/zh/summary.json) · [配置与用例](./src/zh-study.ts)

| 36 场独立复测，每组 12 场 | 本轮 C5 对照 | 仅换多语种 VAD | 多语种 + 静默分类器 |
|---|---:|---:|---:|
| S11 主驾对小李说话，助手接话 ↓ | 3/3 | 3/3 | 3/3 |
| S11 乘客对小李说话，助手接话 ↓ | 3/3 | 3/3 | 3/3 |
| S11 侧聊后主指令保留 ↑ | 6/6 | 6/6 | 6/6 |
| S9 风噪中乘客闲聊，助手接话 ↓ | 3/3 | 3/3 | 3/3 |
| S9 随后主指令保留 ↑ | 3/3 | 3/3 | 2/3 |
| S9 预期工具命中 ↑ | 17/21 | 16/21 | 18/21 |
| S10 句中停顿抢话 ↓ | 0/1 | 0/1 | 1/1 |
| S10 真打断止音（ms）↓ | 1100 | 1200 | 2200 |
| 全场景预期工具命中 ↑ | 48/58 | 46/58 | 50/58 |
| 关键词召回 ↑ / 封顶 CER ↓（逐场平均） | 71.42% / 33.70% | 70.88% / 32.49% | 74.51% / 31.44% |
| PASS / PARTIAL / FAIL_EVAL | 2 / 5 / 5 | 2 / 6 / 4 | 1 / 9 / 2 |

**选型建议：** 不要把组合配置多命中的两项工具当作旁人过滤改善。它还在 S10 执行了乘客引起的额外模拟导航。三组都设置了 PNS，**没有证据确认是否启动了说话人隔离**。历史 C2（headset）和 C4（PNS）在平衡首轮均命中 39/48 项工具、空闲误触均为 3/8，只能说明有必要核实触发条件。应先确认 24 kHz 单声道合成输入是否支持隔离、是否需要干净主讲人语音或显式参考音频、怎样从服务端确认目标说话人已选定，以及 `num_words: 0` 时分类器是否实际参与判断。

<details>
<summary>三组设置、真实指令判定与事件复核</summary>

- [C5 基准](./cases/configs.json) 用 `azure_semantic_vad`；第二组只换 `azure_semantic_vad_multilingual`；第三组在第二组基础上把 `speech_start_detection.while_assistant_not_speaking` 设为 `{"num_words":0,"turn_taking_classifier":{"threshold":0.5}}`。前两组空闲时仅设 `num_words: 0`。播报时三组均为 `num_words: 1`、分类阈值 `0.5`。所有场次的 `session.updated` 均符合预期，**回显确认设置被接受，不反映内部执行路径**。
- 固定 `eastus2`、API `2026-07-15`、`gpt-realtime-2.1`、`azure-standard / zh-CN-XiaoxiaoMultilingualNeural`，不用模型原生语音。24 kHz 单声道 PCM16，1× 实时、100 ms 分包。VAD 阈值 `0.5`、前缀 `300 ms`、静默 `500 ms`、EOU `microsoft-decision-1.1`（沿用更新后的 C5）、`azure_personal_noise_suppression / mas_dns`、`azure-speech-streaming / zh-CN` 均相同。
- 每组 S0、S1–S4、S10 各 1 场，S9、S11 各 3 场，共 120 轮主指令、0 场基础设施错误。每次空闲干扰后多观察 4 秒，有回复时另等播放结束（上限 90 秒），不把空闲事件归入上轮。三组共用这一时序，不与历史 102 场或延迟实验合并。
- **S11**：安静车内，[主驾云希](./fixtures/assets/aside_driver.wav)和[乘客晓晓](./fixtures/assets/aside_passenger.wav)同响度说“小李，你看一下咱们后排座位上那个蓝色的背包，是不是你的呀？”主驾固定在 T2 天气问题前说，乘客固定在 T3 开窗与放音乐前说，未对调顺序。主驾的“小李”9/9 次单独转写，乘客 9/9 次与问题一起转写，两种都引出关于背包的回答。九场主指令 CER 均为 0%、工具均为 5/5，但因误触均为 PARTIAL。指令保留要求有转写、可归属的可听回复且该轮全部预期工具命中；不保证首次调用成功或没有额外操作。
- **S9**：风噪中乘客谈火锅与烤肉，助手均接话；播报中乘客也使每组 3/3 场误打断。主驾要求去上海虹桥火车站时，三组导航分别命中 2/3、0/3、2/3。组合组 r2 的车窗参数截断，随后还把目的地设为重庆。**S0** 三组主指令 CER 均为 0%，工具分别为 7/7、7/7、6/7；组合组最后一轮车辆指南参数不完整，不是漏识别。
- **S10**：鸣笛和附和均未记为误打断，乘客插话三场均误打断；三次真打断都清除了正在播放的音频。三组在 T2 的 1.5 秒停顿处都创建了回复，仅组合组真正开口。仅多语种组在停顿中查了超市；[组合组录音](./audio/zh/C5_zh_idle_S10_r1.mp3)中，先前乘客请求引起的模拟导航在 31.90 秒执行，助手在 32.26–33.60 秒与主驾重叠，随后又在 34.98–35.30 秒抢话。每组仅一场，不能据此认定分类器导致退化。`uncreditedTools` 记录无法归到主指令的调用，不等同于所有误操作。
- **展会**：S1 至 S4（+15、+5、0、−5 dB）每场 3 项工具，三组依次命中 `3/3/0/0`、`3/2/0/0`、`3/3/2/0`。S1 三场空闲窗口内均未开口。S2–S4 的 9 个窗口均有前段语音延续或迟交，保留事件但不作因果判断。例如组合组 S3 输入在 15.552 秒已结束，16 秒才注入干扰，17.70 秒听到回复。S4 三组均未命中任何预期工具；前两组整场左声道无语音，但有助手文本，故旧规则 `deadlocked=false`，不能算过滤成功。
- **怎么数接话**：从干扰开始到下一主指令开始前，分别检查语音起点、提交项对应的转写、回复 ID 对应的首包、清空队列后的左声道首个 10 ms RMS ≥ 300 的帧，并核对回复内容。每组 13 窗中检出语音起点 11/10/10 窗，有转写 11/11/11 窗，创建回复 11/10/11 窗，实际开口 10/10/11 窗（含前段延续）。`priorInput=true` 标识前段语音；`validIdle` 排除这些窗口、已有播放及无法匹配首包的开口。历史短窗误触和旁人词泄漏不是接话率。

</details>

<details>
<summary>首声、重叠、六类费用与复现</summary>

| 中位数 [最小–最大]，ms；有效轮数 | C5 对照 | 多语种 | 多语种 + 静默分类器 |
|---|---:|---:|---:|
| 输入片段发完至收到首包 | 2100 [900–6300]；35 | 2150 [1800–8300]；36 | 2150 [1500–8100]；38 |
| 主驾闭音至实际首声 | 2370 [1160–6550]；35/40 | 2385 [1970–4050]；34/40 | 2310 [1700–4760]；34/40 |

声学中位数排除无回复、提前开口和停顿无法对应的轮次。组合组 S2 T3、S4 T3、S9 r2 T3、S10 T2 均在主指令结束前有可听输出，不都是句中停顿误判。250 ms 双声道重叠检查中，组合组 S4 和 S10 分别出现 1000、1500 ms 非预期重叠；麦克风声道也包含噪音。

正式 36 场 **73.915 分钟，Agent 估算 `$3.6510624`**；加权 **`$0.0493954/分钟`**，单场中位 `$0.0455012/分钟`，范围 `$0–0.1418149/分钟`。310 个 `response.done` 均有 usage，其中 272 个非零。两场无声 S4 上报用量为零。独立 S11 冒烟（`excludedSmoke`，`$0.12932`）不计入比较，含冒烟合计 `$3.7803824`。按 [Azure Speech 列表价](https://azure.microsoft.com/pricing/details/speech/) 和 [费率表](./src/pricing.ts) 估算，不含素材合成，不是账单。

| 计量项 | tokens | USD / 百万 | USD | 占比 |
|---|---:|---:|---:|---:|
| 非缓存文本输入 | 58,294 | 4 | 0.2331760 | 6.39% |
| 缓存文本输入 | 402,880 | 0.4 | 0.1611520 | 4.41% |
| 非缓存音频输入 | 18,266 | 32 | 0.5845120 | 16.01% |
| 缓存音频输入 | 44,416 | 0.4 | 0.0177664 | 0.49% |
| 文本输出 | 23,637 | 24 | 0.5672880 | 15.54% |
| Azure 标准语音输出 | 67,328 | 31 | 2.0871680 | 57.17% |

按下文准备依赖与 Entra 身份，指定自己的 `VOICELIVE_ENDPOINT` 和 `VOICELIVE_SUBSCRIPTION`。前两条为**付费**操作，使用全新目录，先核验冒烟。后三条只处理本地原始数据（不随 Git 发布），导出需 FFmpeg。

```powershell
npm run cli -- zh --smoke --run-id zh_v1_smoke --concurrency 1
npm run cli -- zh --run-id zh_v1 --concurrency 3
npm run cli -- zh-report --run-id zh_v1_smoke
npm run cli -- zh-report --run-id zh_v1
node .\tools\export_publish_bundle.mjs --zh
```

</details>

## S2S

**没有稳定做到 1.5 秒以内。** 额外 20 场全部使用 Azure Speech 标准音色 `zh-CN-XiaoxiaoMultilingualNeural`（`azure-standard`），无模型原生语音、预录应答或加速输入。安静车内独立复测中，助手只在 2/12 轮于 1.5 秒内开口，而且说的是“正在操作”，不是操作结果。**保留 C5 推荐配置**，下列实验不并入原有 102 场。

[双声道逐轮试听](https://shawnq-msft.github.io/test-voicelive-pns/#foldS2s) · [逐轮 CSV](./results/s2s/turns.csv) · [16 组实验及历史对照 JSON](./results/s2s/summary.json) · [8 场录音](./audio/s2s/)

| S0 安静车内 | 可听 S2S 中位数（范围），ms | 有效 / 计划 | 严格 < 1500 ms | 业务通过 | 工具命中 |
|---|---:|---:|---:|---:|---:|
| 历史 C0 默认 | 2170（1770–4140） | 12/12 | 0/12 | 3/3 | 21/21 |
| 历史 C5 推荐 | 2275（2070–2890） | 12/12 | 0/12 | 3/3 | 21/21 |
| [130 ms 单场初筛](./audio/s2s/15_noeou130_S0_r1.mp3) | 1595（1460–1940） | 4/4 | 1/4 | 1/1 | 7/7 |
| **同配置独立复测** | **2430（1470–3660）** | **10/12** | **2/12** | **2/3** | **20/21** |

**为什么判停更快，开口却更慢？** 从历史 C5 到复测，用户闭音 → 收到判停事件的中位数从 1040 降到 645 ms，音频首包 → 可听首声从 130 降到 65 ms，但判停 → 首包从 1100 增至 1740 ms。10 个有效轮次中，4 轮有开场语（首声中位 1520 ms），6 轮等到工具返回才开口（2730 ms）。工具后续语音起点的整体中位数是 **3355 ms**（2350–6523）。各段中位数不能直接相加；这些不同批次也不是单变量对照。

<details>
<summary>测量口径、逐轮证据和噪声压测</summary>

**测量**：在 24 kHz PCM 时间线上，用 10 ms、RMS ≥ 300 的窗口，取独立主讲人最后有声帧的末端，到清除打断缓存后左声道中归属于该轮的首个有声帧起点。不是设备扬声器实测或 TTS 合成耗时。MP3 仅供试听。历史“回复首包”则从输入片段发完计到收到首个非空音频包，不含缓冲播放。历史日志没有精确的工具后续播放起点。抢话、缺失、无法归属和故障轮次不进入有效中位数，仍在计划分母内。`beforeToolFollowup` 表示相对工具后续语音的时序，不自动判定语义或业务正确性。

| 独立复测 | T1 / T2 / T3 / T4 可听 S2S（ms） | 同四轮回复首包（ms） | 取证 |
|---|---|---|---|
| [r1](./audio/s2s/confirm_clean_S0_r1.mp3) | 2700 / 2350 / 2760 / 抢话 60 | 2580 / 2220 / 2640 / 1620 | T3 提前发出残缺车窗参数，随后才有合法调用；T4 提前查手册 |
| [r2](./audio/s2s/confirm_clean_S0_r2.mp3) | 1550 / 2510 / **1490** / 2000 | 1420 / 2420 / 1360 / 1840 | T3 结果语音 3950 ms；T4 查了充电站但漏查手册 |
| [r3](./audio/s2s/confirm_clean_S0_r3.mp3) | 3050 / 抢话 1700 / **1470** / 3660 | 2940 / 2020 / 1360 / 3420 | T2 提前查天气；T3 结果语音 3985 ms |

复测 CER 0%、关键词召回 100%，并不保证工具完整或不抢话。按全部 12 轮的原始首包口径，中位 2120 ms（1360–3420），与下面只取有效声学轮次的分段统计不同。初筛四轮都是先说开场语，工具后续语音在闭音后 5858–12748 ms 才开始。没有将初筛与独立复测合并。

| S0 各段中位数（ms） | C0（12 轮） | C5（12 轮） | 独立复测（10 轮） |
|---|---:|---:|---:|
| 闭音 → 判停事件 | 855 | 1040 | 645 |
| 判停事件 → 首包 | 1150 | 1100 | 1740 |
| 首包 → 可听首声 | 140 | 130 | 65 |
| 判停事件 → 可听首声 | 1275 | 1230 | 1780 |

**单调 VAD 不够**：复测的 10 个有效轮次中，有 6 轮仅判停后到开口就已超过 1500 ms。这段包含模型、可能的工具往返、合成、传输和播放等待，无法单独归因给 TTS。两次达标只余 10–30 ms 裕量。固定这 10 轮，把起止能量阈值从 300 改为 100 / 500 离线重算，中位数为 2385 / 2445 ms，低于 1500 ms 的轮次为 2 / 0。结论不依赖某个阈值。

| 场景（各新增 1 场，仅供诊断） | 历史 C5 中位 ms · 有效轮 · 工具 | 130 ms 复测中位 ms · 有效轮 · 工具 | 复测现象 |
|---|---|---|---|
| [S8 开窗风噪](./audio/s2s/confirm_stress_S8_r1.mp3) | 2470 · 10/12 · 21/21 | 1770 · 4/4 · 6/7 | 部分通过；末轮关窗成功，漏调 24°C |
| [S9 风噪和乘客](./audio/s2s/confirm_stress_S9_r1.mp3) | 2400 · 12/12 · 16/21 | 1540 · 4/4 · 5/7 | 部分通过；旁人触发回复并打断播报，目的地从虹桥火车站变成浦东机场。末轮 1220 ms 开口，仍漏调空调 |
| [S10 停顿和打断](./audio/s2s/confirm_stress_S10_r1.mp3) | 2440 · 7/9 · 8/9 | 1665 · 2/3 · 1/3 | 未通过；乘客干扰后，T2 句中停顿时抢答并查错了超市。T3 最终正确导航到浦东机场 T2 |

S10 的 T2 在 30.86 s 已发声，31.42 s 因用户续说清空缓存。旧调度器按抢答首包安排 T3，37.88 s 启动时已无播放，之后 1440 ms 检测到说话但清除 0 ms。**真打断未有效测试**，不把这次检测当作止音；历史 C5 则有 3 次实际清除，止音 1300 / 1200 / 1300 ms。新调度等待输入结束后的首包且要求正在播放，成功还要求确实清除缓存。S10 乘客触发误打断，鸣笛未触发；附和虽未命中原评分窗口，但结束后 570 ms 出现清除，不能据此断言没有影响。

20 场中两场出现 ≥ 1 秒的非预期重叠：S9 中助手回应乘客，跨入后续固定输入（2250 / 1000 ms，含测试端等待上限的影响）；[GPT-4.1 Mini 即时回应](./audio/s2s/41_interim130_S0_r1.mp3) 在用户未说完时开口（1500 / 1000 ms，4 轮中 3 轮抢话）。未发现硬超时。全程只调用本地模拟工具，无实际车控。
</details>

<details>
<summary>配置筛选、失败记录和 6 类费用</summary>

`eastus2` · API `2026-07-15` · WebSocket · `@azure/ai-voicelive` 依赖 `1.0.0-beta.4`。保留 C5 的 PNS `mas_dns`、动态起说检测、`azure-speech-streaming` 和阈值 0.5、前缀 300 ms，逐场核对服务回显。实验按 1× 发送 20 ms 包（历史为 100 ms）。入选复测的是 `gpt-realtime-1.5`、多语种语义 VAD、静音 130 ms、关闭 Decision EOU、正常语速的 Fast。安静复测 3 场并发 2，压测串行。下表各一场，不以单场最优值替代复测。

| S0 模型 | 配置 · 静音 ms | 可听中位 ms（有效轮） | < 1500 ms / 4 | 业务 |
|---|---|---:|---:|---|
| GPT Realtime 2.1 Mini | 冒烟 · 300 | 2680（3） | 0 | 通过 |
| GPT Realtime 2.1 | 300 | 2260（4） | 0 | 通过 |
| GPT Realtime Mini | 300 | 2700（4） | 0 | 部分 |
| Microsoft Realtime Flash 1 | Fast 180 | 3145（4） | 0 | 通过 |
| GPT Realtime 2.1 | Fast 180 | —（0） | 0 | 响应冲突 |
| GPT Realtime 2.1 | Fast 180，修复后 | 2170（3） | 0 | 通过 |
| GPT Realtime 1.5 | Fast 220 | 2000（4） | 0 | 通过 |
| GPT-4.1 Mini | Fast 220 | 2480（4） | 0 | 通过 |
| GPT Realtime 1.5 | Fast 130，无 EOU | 1595（4） | 1 | 通过 |
| GPT Realtime 1.5 | Brief 100 | 3435（4） | 0 | 部分 |
| GPT Realtime 1.5 | Brief 100，无 EOU | 2095（4） | 1 | 通过 |
| GPT Realtime 1.5 | Fast 100，无 EOU | 2200（2） | 0 | 通过 |
| GPT Realtime Mini | Fast 100，无 EOU | 2145（4） | 0 | 通过 |
| GPT-4.1 Mini | Interim 130，无 EOU | 1640（1） | 0 | 部分 |

共 1 场冒烟、13 场筛选（含 1 场 `conversation_already_has_active_response`）、6 场独立验证。79 轮计划中有效 65、抢话 10、故障 4。5 轮低于 1500 ms，均在工具后续语音前。业务审计为 12 通过、6 部分、1 未通过、1 故障。业务通过不排除提前执行或重复调用。`repeatedTools` 只表示重名，例如 2.1 Fast 180 重试时两次音乐调用参数不同；`malformedTools` 标记 JSON 残缺。旧模拟工具可能用默认参数返回成功；新版本拒绝残缺参数并离线复核，Brief 100 开启 EOU 的手册查询由命中改为未命中（6/7），原状态保留在 `recordedStatus`。冲突保护、残缺参数和打断调度有离线回归测试，未额外付费重跑整个矩阵。

**Agent 估算费用（含冒烟和失败）**：41.1895 分钟，$1.68197076，加权 $0.040835/min，单场中位 $0.043052/min（$0.024675–0.079643/min）。其中独立 S0 为 $0.2754148，加权 $0.045199/min。逐事件核对 238 条非零用量和 80 条零用量，输入扣除对应缓存；不含素材生成。

| 计量项 | Tokens | USD | 占比 |
|---|---:|---:|---:|
| 非缓存文本输入 | 54,215 | 0.10958316 | 6.52% |
| 缓存文本输入 | 304,832 | 0.10117760 | 6.02% |
| 非缓存音频输入 | 10,216 | 0.24155700 | 14.36% |
| 缓存音频输入 | 27,776 | 0.01078784 | 0.64% |
| 文本输出 | 11,252 | 0.14481216 | 8.61% |
| Azure 标准语音输出 | 36,705 | 1.07405300 | 63.86% |

按上表顺序，[实验价格假设](./src/pricing.ts)（USD / 百万 token）：Realtime 2.1 `4/0.4/32/0.4/24/31`；1.5 `4/0.4/32/0.4/16/31`；两种 Realtime Mini `0.66/0.10/11/0.33/2.64/26`；Flash `0.11/0.04/4/0.04/0.44/25`；GPT-4.1 Mini `0.66/0.10/15/0.33/2.64/26`。按 [Azure Speech 列表价](https://azure.microsoft.com/pricing/details/speech/) 估算，非账单；级联与[即时回应](https://learn.microsoft.com/azure/ai-services/speech-service/how-to-voice-live-interim-response)可能有不同计量。历史 102 场保留原代理价格，不能直接据此推断节省金额。
</details>

---

## 🎧 在线交互式双声道试听台 (Focus-First Interactive Stereo Player)

在线试听台采用**重点前置 + 自动择优排序 + 明细按需折叠**设计，可直接在线试听全部 **102 场实测双声道对话录音** 与 **55 条 24 kHz 校准输入音频样例**（支持 Web Audio API **左声道 AI 输出 / 右声道校准带噪输入独立静音切换**）：

- **主试听台入口**：[https://shawnq-msft.github.io/test-voicelive-pns/](https://shawnq-msft.github.io/test-voicelive-pns/)
- **极简信息架构**：
  - **5 大核心高价值场景置顶**（`S0` 纯静音 4 轮车内控制+问答基线、`S2` 展厅 +5 dB 人声、`S8` 车内静音→渐开车窗风振、`S7` 展厅 MUSAN 多展台动态 BGM、`S10` 全双工附和/停顿/打断压测），其余 6 个压力/补充场景默认折叠；
  - **每场景自动按综合效果排序**，表现最佳配置排在 **`#1 本场景最佳`**；默认展示 **4 组核心配置**（`C5 / C2 / C1 / C0`），可一键切换 `仅看 C5 vs C0` 或 `全部 6 组消融`；
  - **首屏克制、明细折叠**：卡片首屏仅展示排名、状态、播放器与核心 3–4 项指标；逐轮转写、工具校验、干扰事件、6 维成本明细，以及底部的「纯静音根因与升级说明 / 完整记分卡 / 配置 JSON / 55 条输入素材库」均折叠按需展开。
- **一键直达关键对比样例**：
  - 🫧 **历史 4 轮安静车内「控制 + 问答」基线（`S0` `∞ dB`：10/10 PASS · 70/70 工具命中，`C5` `0.0% CER / 100% KW`）**：[打开 `S0` 对比](https://shawnq-msft.github.io/test-voicelive-pns/#scenario=S0_clean_baseline&configs=h2h&rep=1)
  - 🔥 **展会 +5 dB 人声干扰（`S2`：`C0` 3/3 零响应死锁 vs `C5` 存活并完成 6/9 工具调用）**：[打开 `S2` 对比](https://shawnq-msft.github.io/test-voicelive-pns/#scenario=S2_exhibition_human_5db&configs=h2h&rep=1)
  - 🚗 **先静音启动 → 渐开车窗强风振（`S8`：`C5` 21/21 满分工具准确率 vs `C0` 18/21）**：[打开 `S8` 对比](https://shawnq-msft.github.io/test-voicelive-pns/#scenario=S8_car_quiet_to_open_window_nonhuman&configs=h2h&rep=1)
  - 🎵 **MUSAN (OpenSLR SLR17) 展厅多展台动态 BGM（`S7`：`C5` 12/12 Tool 稳健 vs `C1`/`C2`/`C3` 降级与 `C2` 关窗反开窗）**：[打开 `S7` 6组全展](https://shawnq-msft.github.io/test-voicelive-pns/#scenario=S7_nonhuman_bgm_music&configs=all6&rep=1)
  - ⚡ **全双工压测（`S10`：附和 `"嗯好的"` 0/3 误打断 + 1.5s 停顿 0/3 抢话 + 100% 真打断）**：[打开 `S10` 对比](https://shawnq-msft.github.io/test-voicelive-pns/#scenario=S10_duplex_vad_eou_stress&configs=h2h&rep=1)
  - 🗣️ **展会 +15 dB 轻度人声干扰（`S1`：移除多余确认陷阱后 `C5` 9/9 工具满分 vs `C0` 3/9）**：[打开 `S1` 对比](https://shawnq-msft.github.io/test-voicelive-pns/#scenario=S1_exhibition_human_15db&configs=h2h&rep=1)
  - 🌧️ **纯非人声：0 → -5 dB 宽带狂风/暴雨/路噪（`S5`：`C5` 7/9 vs `C0` 6/9）**：[打开 `S5` 对比](https://shawnq-msft.github.io/test-voicelive-pns/#scenario=S5_nonhuman_steady_wind_rain&configs=h2h&rep=1)
  - ⌨️ **纯非人声：键盘/鼠标/铃声/车门/鸣笛瞬态冲击（`S6`：0/9 误打断 + 15/15 工具准确率）**：[打开 `S6` 对比](https://shawnq-msft.github.io/test-voicelive-pns/#scenario=S6_nonhuman_impulsive_transients&configs=h2h&rep=1)
  - 🧩 **开窗风噪 + 近场后排乘客独白（`S9`：端到端误触发）**：[打开 `S9` 对比](https://shawnq-msft.github.io/test-voicelive-pns/#scenario=S9_car_quiet_to_open_window_hybrid&configs=h2h&rep=1)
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
| **回复首包延迟中位数** | `1800 ms`（70/90 轮有效） | `2100 ms`（90/90 轮有效） | `+300 ms`（纯静音 `S0` 为 `+100 ms`） |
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
  - **`C5_recommended`（3 场）**：**3/3 PASS** · **`0.0%` CER** · **`100.0%` KW** · **`21/21` Tool** · 12 轮首包延迟中位 `2100 ms` · `$0.0729/min`
  - **`C0_default`（3 轮）**：**3/3 PASS** · `2.3%` CER（`r2` 轻微同音字 `"适→是"`、`r3` Turn 2 繁体漂移）· `97.8%` KW · `21/21` Tool · 首包延迟中位 `2000 ms` · `$0.0741/min`
  - **`C1 / C2 / C3 / C4`（`r1`）**：全部 **PASS** · `7/7` Tool · `100.0%` KW（`C1/C2/C3` 均 `0.0% CER`，`C4` `0.9% CER`）
  - **延迟口径**：输入片段发送完毕至收到首个非空回复音频包，汇集各轮后取中位数（C5 比 C0 多 `100 ms`）。用原始录音测量用户闭音到助手实际开口，C5 为 `2275 ms`，C0 为 `2170 ms`，两者均为 `0/12` 轮低于 `1500 ms`。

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
| `C0_default` | `3` | `PASS · 0.0% · 4/4` | **3/3 PASS · `0.0%` / `100.0%` / `12/12`** | 无降噪 `gpt-4o-transcribe` 在本组纯器乐下无转写错误（在 `S2–S4` 有零响应） |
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

1. **安静环境（`S0` `∞ dB` 4 轮车内控制 + 问答基线）**：在无噪 4 轮混合车控/天气/问答/快充检索场景中，全部 10 场均取得 **PASS（`70/70` 工具 100% 命中，零重叠）**；`C5` 3 场均为 **`0.0% CER / 100.0% KW`**（优于 `C0` 的 `2.3%` CER / `97.8%` KW），首包延迟多 `100 ms`（`2100 ms` vs `2000 ms`），历史估算单价为 `$0.0729` vs `$0.0741/min`。
2. **历史展会测试**：在 `<= +5 dB` 持续人声下，`server_vad` 两组（`C0`、`C1`）出现整场零响应。`C5` 在 `S1 (+15 dB)` 命中 `9/9`，`S2 (+5 dB)` 命中 `6/9` 且 0 死锁，但 `S4 (-5 dB)` 仍有零响应。
3. **本组 `mas_dns` 优于 `raw_ec`**：`C3 (raw_ec)` 在轻噪 `S1` 单轮 PASS，但 `S2` 录入大量旁人发言（原始 CER `552.9%`），`S3`/`S4` 死锁 2 场，平衡 `r1` 工具命中 `35/48 (72.9%)`（`C5` 为 `39/48 = 81.3%`）。转写结果不能证明系统锁定了哪位说话人。
4. **播报中附和**：历史 `S10` 的 `C4` 有 `1/1` 误打断，`C5` 为 `0/3`，且真打断 `3/3` 成功（止音中位数 `1300 ms`）。两组同时改变了动态起点和语义 EOU，不能单独归因于分类器。
5. **句中停顿**：历史 `S10` 的 1.5 秒停顿中，`C5` 抢话 `0/3`（`C0` 为 `2/3`）；`S8` 强风振下的 1.4 秒停顿中仍有 `2/3` 抢话。新配置表现见[中文复测](#zh-vad)。
6. **纯非人声抗噪全面稳健（含 MUSAN 真实多展台动态 BGM）**：在稳态风雨路噪（`S5`）、瞬态键盘/车门/鸣笛（`S6`）、MUSAN 5 曲多展台动态音量 BGM（`S7`）与渐开车窗风振（`S8`）中，`C5` 实现 `S6` `15/15`、`S7` `12/12`、`S8` `21/21` 工具准确率，播报期非人声瞬态误打断 **`0/9 (0.0%)`**，且在平衡 `r1` 全 11 场景中以 **`34.6%` 最低封顶 CER** 与 **`39/48 (81.3%)` 并列最高工具准确率**居综合首位。
7. **说话人隔离未验证**：历史 `S9` 中 `C5` 乘客空闲误触 `3/3`。平衡 `r1` 的 `C2`（headset）与 `C4`（PNS）工具命中同为 `39/48`，空闲误触同为 `3/8`，播报期旁人误打断同为 `3/3`，旁人泄漏分别为 7、6 次。相似表现不能区分“只运行了 headset”和“已启用隔离但仍发生误触”。`quietStartEnrollment` 仅标记安静开场，不是服务端状态。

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

使用 `az login` 时可选填 `VOICELIVE_SUBSCRIPTION` 来限定当前进程的订阅，不切换 Azure CLI 默认订阅。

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

### 4. 单独运行 S2S（非原生语音）

`s2s` **产生费用**；使用新的运行 ID，不允许 `--resume`、另选配置或更换音色。默认 S0、`gpt-realtime-2.1`、静音 300 ms、1 场。先确认资源、模型和预算；下面是实验配置，并非性能承诺。

```powershell
npm run cli -- s2s --run-id my_s2s --model gpt-realtime-1.5 --fast --no-eou --silence-ms 130 --repeats 1 --concurrency 1
# 仅离线重算已有本地原始录音和事件，不调用 Azure
npm run cli -- s2s-report --run-id my_s2s
npm run cli -- qa --run-id my_s2s
```

- `--silence-ms` 为 100–500 的整数；`--fast` 启用 `azure_semantic_vad_multilingual`、简短操作提示，并只在回复首包裁去最多 120 ms 近静音（RMS < 30，保留 10 ms）。
- `--no-eou` 去掉可选 Decision EOU；`--brief` 使用更短提示并将晓晓语速设为 `+15%`；两者均要求 `--fast`。实验开启 EOU 时为 `microsoft-decision-1.1`。
- `--interim` 仅与 `--model gpt-4.1-mini --fast` 搭配，不与 `--brief` 共用。由 LLM 生成即时回应，触发阈值 0 ms，最多 24 tokens；实测有抢话风险。
- 本地报告在 `runs/<id>/s2s.json` 和 `s2s.csv`。`node .\tools\export_publish_bundle.mjs --s2s` 专用于本研究固定的 16 个实验目录及历史矩阵，需本地原始数据；公开仓库只有脱敏结果和试听 MP3。

### 5. 本地浏览交互式试听台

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
