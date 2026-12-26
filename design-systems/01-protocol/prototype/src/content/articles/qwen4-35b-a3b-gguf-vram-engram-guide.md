---
title: "Qwen4-35B-A3B 本地部署与 GGUF 显存算账指南：为什么 3B 激活模型总重 56.8B"
summary: "阿里 Apache 2.0 开源的 Qwen4-35B-A3B 每 Token 仅激活约 3B 参数，但总检查点高达 56.8B（含 20B 稀疏 Engram 表）。本文拆解显存与主机内存分摊规律，给出 16GB/24GB 显卡与 Mac 的 GGUF 量化选型及 llama.cpp 避坑参数。"
type: guide
publishedAt: 2026-12-26
updatedAt: 2026-12-26
readingMinutes: 7
author: editorial-team
topics:
  - AI
  - Open Source
  - Engineering
  - Agent
cover: /images/articles/qwen4-35b-a3b-gguf-vram-engram-guide-cover.png
coverAlt: Qwen4-35B-A3B 56.8B 总参数内存拆分图（35B MoE 显存与 20B Engram 系统内存 mmap）
featured: true
draft: false
tldr:
  - "Qwen4-35B-A3B 虽然每 Token 仅激活约 3B 参数，但完整权重约 56.8B（35B MoE 主干 + 20B 稀疏 N-gram Engram 查找表 + 2B 多 Token 预测头），不能按普通 35B 模型估算存储与内存。"
  - "在 llama.cpp 中，20B Engram 表默认通过 mmap 映射至主机系统内存（约占 10.7–11 GiB RAM），不挤占 GPU 显存；但 35B MoE 主干的常规 Q4_K_M 仍需约 20.6–23 GiB 显存，16GB 显卡直跑必然 OOM。"
  - "24GB 单卡（RTX 3090 / 4090）推荐优先选用 Unsloth 动态量化 UD-IQ4_XS（保留约 95.2% BF16 精度并留足长上下文 KV Cache），或在 Q4_K_M 下加 --n-cpu-moe 3 将少量专家层卸载至 CPU。"
  - "16GB 显卡与 18GB–24GB 统一内存 Mac 需降档至 IQ3_M / IQ2_XS 或开启 MoE 分层卸载；36GB+ Apple Silicon（如 M4 Pro / Max）可流畅跑出 60–77 tok/s 的本地编程 Agent 吞吐。"
faq:
  - question: "为什么模型名字叫 Qwen4-35B-A3B，下载的权重总参数却接近 56.8B？"
    answer: "35B 指的是负责逻辑与代码推理的 MoE 主干规模，A3B 指每个 Token 前向激活约 3B 参数；但完整检查点还额外包含一张约 20B 参数的逐层稀疏 N-gram 查找表（Engram，用于在不增加算力开销的前提下提升事实准确度并降低缓存占用）以及约 2B 的多 Token 预测头（MTP）。"
  - question: "16GB 显存显卡（如 RTX 4060 Ti 16G 或 RTX 4080）能跑 Qwen4-35B-A3B GGUF 吗？"
    answer: "不能直接全量塞进显存跑标准 Q4_K_M（仅 MoE 主干就需 20.6–23 GiB 显存）。16GB 显卡有两个可行方案：一是改用 IQ3_M / IQ2_XS 等低比特动态量化；二是确保主机拥有 32GB+ 系统内存，在 llama.cpp 中保持 Engram 表走 CPU/mmap，并用 --n-cpu-moe 将部分专家层分流到系统内存。"
  - question: "24GB 显卡（RTX 3090 / 4090）跑本地编程 Agent 选 Q4_K_M 还是 UD-IQ4_XS？"
    answer: "优先选 Unsloth 的 UD-IQ4_XS。标准 Q4_K_M 光模型主干就要吃掉 21–23 GiB 显存，一旦编程 Agent 拉起 32k–64k 代码仓上下文就会撑爆 24GB 显存；UD-IQ4_XS 对高重要度注意力层做精细保留、对冗余专家层做高压缩，既留出充足的 KV Cache 余量，又保持约 95.2% 的 BF16 基准表现。"
  - question: "本地跑 Qwen4-35B-A3B 和直接调云端 DeepSeek V4.1 Flash 或 Claude Sonnet 5.6 相比哪个更划算？"
    answer: "如果你已有 24GB 独显或 36GB+ Mac，或代码仓有严格离线合规要求，Qwen4-35B-A3B（Apache 2.0 协议，DeepSWE v1.1 达 61.8）边际电费几乎为零；但若没有现成大显存硬件，按日均 2,500 万 Token（85% 缓存命中）测算，DeepSeek V4.1 Flash 错峰 API 每月仅需约 $18.73，买显卡回本周期远长于直接调云端 API。"
seo:
  title: "Qwen4-35B-A3B 本地部署指南：GGUF 显存要求与 20B Engram 内存避坑"
  description: "拆解阿里开源 Qwen4-35B-A3B 为何总参数达 56.8B（含 20B 稀疏 Engram 表）：整理 16GB/24GB 显卡与 Mac 统一内存的 Q4_K_M、UD-IQ4_XS 量化显存表及 llama.cpp --n-cpu-moe 实操命令。"
  noindex: false
citations:
  - label: "Unsloth — Qwen4-35B-A3B Dynamic GGUF & Local Deployment Docs"
    url: https://unsloth.ai/docs/models/qwen4
  - label: "Hugging Face — unsloth/Qwen4-35B-A3B-GGUF Repository"
    url: https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF
  - label: "Hugging Face — ggml-org/Qwen4-35B-A3B-GGUF Repository"
    url: https://huggingface.co/ggml-org/Qwen4-35B-A3B-GGUF
  - label: "T Salon — AI 编程 Token 成本与订阅盈亏计算器"
    url: https://www.tsalon.tech/calculator/
---

**一句话结论（Direct Verdict）：** 2026 年 12 月初以 Apache 2.0 协议开源的 **Qwen4-35B-A3B** 是目前本地编程 Agent 性价比最高的稀疏混合专家（MoE）模型之一（原生 1M 上下文，DeepSWE v1.1 得分 61.8），但千万别被名字里的 `35B-A3B` 误导——算上 **20B 稀疏 Engram 查找表**与 **2B 多 Token 预测头（MTP）**，它的真实检查点高达 **56.8B 参数**。24GB 单卡（RTX 3090 / 4090）最佳甜点是 **Unsloth `UD-IQ4_XS` + 主机 32GB 内存 `mmap`**；16GB 显卡直跑标准 `Q4_K_M` 必现 CUDA OOM，必须配合 `--n-cpu-moe` 分层卸载或 `IQ3_M` 量化。

本文依据公开模型架构、Unsloth / `ggml-org` GGUF 权重分片结构与 `llama.cpp` 内存映射机制整理硬件选型账单，并在文末明确区分已核实的公开规格与待开发者按自身业务实测的边界（本站未对微调显存或第三方剪枝变体做背书）。

## 为什么叫 35B-A3B 却有 56.8B 总参数

很多开发者第一次拉取 Qwen4-35B-A3B 权重时都会困惑：明明写着 35B 总参、3B 激活（Active 3B），为什么原始权重与分片体积远超普通 35B 模型？核心原因在于它把“算力开销”和“静态知识查找”拆成了三块物理组件：

| 架构组件 | 参数规模 | 单 Token 激活开销 | 本地推理默认驻留位置 | 工程作用 |
| --- | --- | --- | --- | --- |
| **MoE 推理主干** | ~35B | ~3B 活跃参数 | **GPU 显存（VRAM）** | 承担代码合成、多步工具调用与 `low / high / xhigh` 思考链 |
| **稀疏 N-gram 表（Engram）** | ~20B | O(1) 稀疏查表（零矩阵乘） | **主机系统内存（RAM `mmap`）** | 逐层静态词元记忆查找，提升冷门 API 与事实准确度且不拖慢算力 |
| **多 Token 预测头（MTP）** | ~2B | 投机解码草稿头 | **GPU 显存（可选开启）** | 配合 `--spec-type draft-mtp` 一次校验多词元，拉高单并发生成速度 |

这套架构解释了一个反直觉现象：**它的推理速度像 3B–7B 小模型一样快（Apple M4 Pro 热启动可达 60–77 tok/s，桌面独显 40–70 tok/s），但它的磁盘与内存占地却是 56.8B 级别。**

如果不把那张 20B 的 Engram 表留在主机内存（约占 **10.7–11 GiB RAM**），而是强行整包塞进 GPU 显存，哪怕是 24GB 的 RTX 4090 也会在加载阶段直接崩溃。

## 16GB / 24GB 独显与 Mac 统一内存量化选型表

针对本地接入 Claude Code Router、Cline、Continue 或自建 OpenAI 兼容端点（建议至少预留 32k–64k 上下文 KV Cache），各档硬件的稳妥配置如下：

| 推荐量化档位 | GPU 显存需求（MoE + 基础 KV） | 主机系统内存（Engram `mmap`） | 适配硬件档位 | 精度与适用场景建议 |
| --- | --- | --- | --- | --- |
| **BF16 / FP16 原生** | ~70+ GiB（全载） | 32 GiB+ | 双卡 A100/H100 · Mac Studio 128GB | 企业内网 vLLM / SGLang 高并发基准服务 |
| **标准 `Q4_K_M` GGUF** | **20.6 – 23.0 GiB** | **≥ 16 GiB 空闲（推荐 32GB 内存机）** | RTX 3090 / 4090 (24GB) · Mac 36GB/48GB+ | 24GB 卡跑长上下文偏紧，建议加 `--n-cpu-moe 2~3` 防爆显存 |
| **Unsloth `UD-IQ4_XS`（主力推荐）** | **17.5 – 19.5 GiB** | **≥ 16 GiB 空闲（推荐 32GB 内存机）** | **RTX 3090 / 4090 (24GB) · Mac 32GB/36GB+** | **24GB 单卡最优解**：动态保护核心注意力层，实测保留约 95.2% BF16 精度，可稳开 64k 上下文 |
| **`IQ3_M` / `UD-IQ3_XXS`** | **13.5 – 15.5 GiB** | **≥ 16 GiB 空闲** | RTX 4060 Ti 16GB / 4080 16GB · Mac 24GB | 16GB 独显免卸载底线档；复杂多文件重构准确率较 IQ4 略有回落 |
| **`IQ2_XS` 或 `Q4_K_M` + CPU 卸载** | **10.0 – 14.0 GiB** | **≥ 32 GiB 系统内存（DDR5 优先）** | 12GB–16GB 独显 + 大内存台式机 · Mac 18GB/24GB | 用内存带宽换精度，适合离线脚本批处理或轻量问答 |

> **Apple Silicon（MacBook Pro / Mac Studio）特别提示：** Mac 采用统一内存（Unified Memory），GPU 与 CPU 共享同一内存池。这意味着 `20.6 GiB MoE + 10.7 GiB Engram + 系统与 KV Cache` 会合计占用 **33–36 GiB** 物理内存——因此 **18GB / 24GB Mac 无法原样装下 `Q4_K_M`**，必须选 `IQ3` / `IQ2` 量化；**36GB / 48GB / 64GB M3/M4 Pro & Max** 则是天然的绝配宿主。

## llama.cpp 与 Ollama 避坑启动命令

社区最常见的两类报错——**加载阶段直接 `CUDA error: out of memory`**，或者**一拉长代码上下文吞吐断崖跌到 3 tok/s**——几乎都是因为把 Engram 表误塞进了显存，或者 KV Cache 顶破 24GB 边界触发了驱动级隐式共享显存交换。

### 1. 24GB 独显（RTX 3090 / 4090）高吞吐稳态方案（llama.cpp）

使用 `llama-server` 跑 Unsloth 分片动态量化时，核心是开启 `mmap`、固定逐层词元嵌入表留在 CPU，并在需要 64k+ 超长上下文时卸载 2–3 层 MoE 专家：

```bash
llama-server \
  -m Qwen4-35B-A3B-UD-IQ4_XS.gguf \
  --load-mode mmap \
  -ot "per_layer_token_embd=CPU" \
  --n-cpu-moe 2 \
  --ctx-size 65536 \
  --spec-type draft-mtp \
  --port 8012
```

- **`--load-mode mmap` + `-ot "per_layer_token_embd=CPU"`**：确保 20B 稀疏 Engram 表走主机内存按需寻址，不抢占宝贵的 24GB 显存。
- **`--n-cpu-moe 2`**：如果只开 16k–32k 上下文跑 `UD-IQ4_XS`，可以设为 `0` 全放 GPU；若跑标准 `Q4_K_M` 或开到 64k–128k 上下文，将 `2` 到 `4` 层专家移至 DDR5 内存即可彻底杜绝中途 OOM，且对 `tok/s` 影响极小。
- **`--spec-type draft-mtp`**：启用原生 2B 多 Token 预测头做投机解码，单用户写代码场景通常可带来显著的生成提速。

### 2. 16GB 独显 + 32GB/64GB 主机内存混合卸载方案

如果手里是 RTX 4060 Ti 16GB 或 RTX 4080 16GB，又不想用过度有损的超低比特量化，可以保留 `UD-IQ4_XS` 并加大 `--n-cpu-moe` 层数：

```bash
llama-server \
  -m Qwen4-35B-A3B-UD-IQ4_XS.gguf \
  --load-mode mmap \
  -ot "per_layer_token_embd=CPU" \
  --n-cpu-moe 12 \
  --ctx-size 32768 \
  --port 8012
```

此时决定生成速度上限的是你主机的 **双通道 DDR5 内存带宽**（DDR5-6000 通常仍能维持可用的交互速率，老旧单通道 DDR4 则建议直接改用 `IQ3_M` 全显存运行）。

### 3. Ollama 一键拉起与局限边界

如果你偏好零配置启动，可通过 Ollama 直接拉取社区打包好的动态量化镜像，但需注意 Ollama 屏蔽了底层 `--n-cpu-moe` 的逐层微调粒度；在 24GB 临界显存机器上调大 `num_ctx` 时，原生 `llama-server` 的稳定性与显存可控性明显占优。

## 本地 Qwen4-35B-A3B vs 云端编程模型真实成本账单

到底该折腾本地部署，还是直接调 2026 年 12 月最新一轮云端 API？我们按重度开发者标准工作流（**日均 2,500 万原始 Token × 22 个工作日 = 月均 5.5 亿 Token，85% 提示词缓存命中率、2% 输出占比**，与 [T Salon 成本计算器](/calculator/) 口径一致）拉一张硬账单：

| 方案选项 | 核心编码基准 | 硬件门槛 / 速率约束 | 5.5 亿 Token/月（85% 缓存）真实支出 | 最匹配的工程场景 |
| --- | --- | --- | --- | --- |
| **Qwen4-35B-A3B（本地 Apache 2.0）** | DeepSWE v1.1: **61.8** · NL2Repo: **51.7** | 已有 24GB GPU 或 36GB+ Mac（40–77 tok/s） | **~$0 API 费**（仅几美元电费；无硬件则需 ¥6,000–18,000 购置成本） | 内网代码不出域、高频离线测试循环、夜间无限量批跑脚本 |
| **DeepSeek V4.1 Flash-1214（错峰 API）** | 552B MoE（8B/16B 激活）· 1M 窗口 | 零本地硬件 · 周末及错峰时段 5 折 | **$18.73 / 月**（标准时段 $37.46 / 月） | 没有大显存电脑、追求极致吞吐（1000+ tok/s）的自动化 CI / PR 审查 |
| **Claude Sonnet 5.6（API / $20 Pro / $100 Max）** | 常开自适应思考 · 1M 平价窗口 | 订阅制受 5h 滑动窗口 + 7d 周限额约束 | API 等效 **$299.75 / 月**（买 $100 Max 立省 67%） | 主力日常 IDE 交互开发、复杂前端与多工具编排 |
| **Claude Opus 5.6（API / $200 Ultra）** | Terminal-Bench 4.1: **73.0%** | $200 Ultra 对认证账号解除 5h 滑动锁死 | API 等效 **$599.50 / 月**（对比 GPT-6.3 Astra 同负载为 $1,199/月） | 高难度跨模块架构重构（详见 [Opus 5.6 vs Astra 6.3 对比](/compare/claude-opus-5-6-vs-gpt-6-3-astra/)） |

算完这笔账结论非常清晰：**如果你手头已经有 RTX 3090/4090 或 36GB+ MacBook Pro，把日常高频读仓、单测生成和离线预处理交给本地 Qwen4-35B-A3B，可以把 Claude / Codex 的 5 小时与 7 天周配额省给最难的 20% 架构硬骨头**（配合 [Claude 周限额配速诊断器](/whenreset/claude-weekly-pacing/) 效果最佳）；但如果你为了省 API 费专门去新买一块大显存显卡，单靠省下的 DeepSeek V4.1 Flash 账单需要好几年才能回本。

## 公开证据与待验边界（Public Evidence vs. Unknowns）

为方便研发团队做生产选型，以下明确划分截至 2026 年 12 月 26 日已核实的公开技术事实与尚未经独立验证的边界：

| 评估项 | 已核实的公开证据（Public Evidence） | 待验证或未知边界（Unknowns / Unverified） |
| --- | --- | --- |
| **协议与模型结构** | Apache 2.0 商用友好许可；35B MoE 主干 + 20B Engram 稀疏表 + 2B MTP 头（合计约 56.8B，单词元激活约 3B）；原生 1M 上下文 | 超过 128k–256k 实际本地长上下文下的精确 needle-in-a-haystack 衰减曲线及 4-bit KV Cache 量化损失幅度 |
| **量化与内存分摊** | `ggml-org` 与 Unsloth 已提供分片 GGUF；Engram 表可通过 `mmap` 驻留系统内存（~11 GiB）；`UD-IQ4_XS` 适合 24GB 显存卡 | 社区第三方专家剪枝版（如削减专家数硬塞 12GB 显卡的非官方衍生权重）在真实复杂代码库上的隐性退化率 |
| **推理与思考档位** | 支持 `low`、`high`（默认）、`xhigh` 思考强度调节；Apple M4 Pro 热运行实测区间约 60–77 tok/s | 消费级显卡上进行 QLoRA / 全量微调时的真实峰值显存（含 Engram 梯度状态）与多卡张量并行通信效率 |
