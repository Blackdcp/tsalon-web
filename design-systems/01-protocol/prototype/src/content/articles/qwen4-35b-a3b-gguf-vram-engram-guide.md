---
title: "Qwen4-35B-A3B 本地部署与 GGUF 显存算账指南：为什么 3B 激活模型总重 56.8B"
summary: "阿里 Apache 2.0 开源的 Qwen4-35B-A3B 每词元仅激活约 3B 参数，但完整检查点达 56.8B（含 20B 稀疏 Engram 表）。本文拆解混合注意力与显存分摊规律，给出 16GB/24GB 独显与 Mac 量化表、llama-server 命令及编程 Agent 接入方案。"
type: guide
publishedAt: 2026-12-26
updatedAt: 2026-12-26
readingMinutes: 10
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
  - "Qwen4-35B-A3B 虽然每 Token 仅激活约 3B 参数（256 路由专家 + 1 共享专家），但完整权重达 56.8B（35B MoE 主干 + 20B 稀疏 N-gram Engram 表 per_layer_token_embd + 2B MTP 投机头）：原生 BF16 磁盘体积约 114 GB，4-bit 打包约 35–37 GB。"
  - "得益于 Gated DeltaNet 线性注意力（O(1) 循环状态）与 Qwen Sparse Attention 混合架构，它的 64k–128k KV Cache 增长远比传统稠密 35B 模型平缓；配合 llama-server -fa on -ctk q8_0 -ctv q8_0，24GB 单卡即可稳开 64k 编程上下文。"
  - "在 llama.cpp 中，20B Engram 表通过 mmap 驻留主机系统内存（约占 10.7–11 GiB RAM），零挤占 GPU 显存；24GB 单卡（RTX 3090 / 4090）最佳甜点是 Unsloth UD-IQ4_XS（保留约 95.2% BF16 精度）+ -ngl 999 --n-cpu-moe 2。"
  - "Apple Silicon 统一内存下 CPU 与 Metal 共享同一物理内存池：36GB+ Mac 切勿加 --n-cpu-moe，应通过 sysctl iogpu.wired_limit_mb 解锁有线显存上限并开满 -ngl 999（M4 Pro 热启动可达 60–77 tok/s）；Ollama 需升级至 >= 0.40.21。"
faq:
  - question: "为什么模型名字叫 Qwen4-35B-A3B，完整权重却接近 56.8B（BF16 约 114 GB）？"
    answer: "35B 指的是负责逻辑与代码合成的混合专家（MoE）主干（256 个路由专家 + 1 个共享专家），A3B 指每个 Token 前向仅激活约 3B 参数；在此之外，检查点还包含一张约 20B 参数的逐层稀疏 N-gram 查找表（Engram，张量名为 per_layer_token_embd，用于 O(1) 零矩阵乘检索冷门 API 与事实记忆）以及约 2B 的多 Token 预测头（MTP）。因此原生 BF16 约占 114 GB 磁盘，常规 4-bit GGUF / Ollama 镜像约占 35–37 GB。"
  - question: "16GB 显存显卡（如 RTX 4060 Ti 16GB 或 RTX 4080 16GB）怎么跑 Qwen4-35B-A3B 最稳？"
    answer: "标准 Q4_K_M 仅 MoE 主干就需 20.6–23 GiB 显存，16GB 卡全载必爆 OOM。若主机拥有 32GB+ 双通道 DDR5 内存，推荐用 Unsloth UD-IQ4_XS 搭配 -ngl 999 -fa on -ctk q8_0 -ctv q8_0 -ot \"per_layer_token_embd=CPU\" --n-cpu-moe 14，并在 NVIDIA 控制面板将 CUDA 系统内存回退策略设为「偏好无系统内存回退」以防 PCIe 隐式交换掉速；若主机内存较慢，则直接改用 IQ3_M / UD-IQ3_XXS 全显存运行。"
  - question: "为什么在 36GB / 48GB Mac（Apple Silicon）上不应该加 --n-cpu-moe 参数？"
    answer: "在独立显卡 PC 上，--n-cpu-moe 的作用是把装不进 VRAM 的专家层分流到系统内存；但 Mac 采用统一内存（Unified Memory），CPU 与 Metal GPU 读写的是同一块物理 DRAM，而 Metal GPU 带宽高达 273–546 GB/s。在 Mac 上加 --n-cpu-moe 不会省下一字节物理内存，反而强迫算子退回较慢的 CPU 核执行。36GB+ Mac 正确做法是用 sudo sysctl iogpu.wired_limit_mb=30720 抬高 Metal 可分配上限，并开启 -ngl 999 全量走 Metal。"
  - question: "本地跑 Qwen4-35B-A3B 和直接调云端 DeepSeek V4.1 Flash、Gemini Helium 或 Claude Opus 5.6 哪个更划算？"
    answer: "如果你已有 24GB 独显或 36GB+ Mac，把代码仓检索、单测生成与高频批处理分流给本地 Qwen4-35B-A3B（Apache 2.0，DeepSWE v1.1 达 61.8），能把 Claude / Codex 宝贵的 5 小时与 7 天配额留给核心架构重构；但切忌仅为了省 API 钱去新买大显存硬件——按月均 5.5 亿 Token（85% 缓存命中）测算，DeepSeek V4.1 Flash 错峰 API 仅需 $18.73/月，Gemini Helium 为 $224.81/月。"
seo:
  title: "Qwen4-35B-A3B 本地部署指南：GGUF 显存算账与 20B Engram 避坑"
  description: "拆解阿里开源 Qwen4-35B-A3B 为何总重 56.8B（含 20B 稀疏 Engram 表与混合线性注意力）：整理 16GB/24GB 显卡与 Mac 显存选型表、llama.cpp 避坑参数及 Agent 接入配置。"
  noindex: false
citations:
  - label: "Hugging Face — Qwen/Qwen4-35B-A3B Official Model Card (Apache 2.0)"
    url: https://huggingface.co/Qwen/Qwen4-35B-A3B
  - label: "Unsloth — Qwen4-35B-A3B Dynamic GGUF & Memory Offload Docs"
    url: https://unsloth.ai/docs/models/qwen4
  - label: "Hugging Face — unsloth/Qwen4-35B-A3B-GGUF & ggml-org GGUF Weights"
    url: https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF
  - label: "Ollama Library — qwen4 Tags (Requires Ollama >= 0.40.21)"
    url: https://ollama.com/library/qwen4
  - label: "T Salon — AI 编程 Token 成本与订阅盈亏计算器"
    url: https://www.tsalon.tech/calculator/
---

**一句话结论（Direct Verdict）：** 2026 年 12 月 4 日以 Apache 2.0 协议开源的 **Qwen4-35B-A3B** 是当前本地编程 Agent 综合性价比最高的稀疏混合专家（MoE）模型之一（原生 `1,048,576` 上下文，DeepSWE v1.1 得分 **61.8**），但名字里的 `35B-A3B` 藏着一个极易踩坑的硬件陷阱：算上 **20B 稀疏 Engram 查找表**与 **2B 多 Token 预测头（MTP）**，它的真实检查点高达 **56.8B 参数**（原生 BF16 磁盘体积约 **114 GB**，4-bit GGUF 约 **35–37 GB**）。24GB 单卡（RTX 3090 / 4090）最佳甜点是 **Unsloth `UD-IQ4_XS` + 主机 32GB 内存 `mmap` + `-fa on -ctk q8_0 -ctv q8_0`**；16GB 独显直跑标准 `Q4_K_M` 必爆 CUDA OOM，需搭配 `--n-cpu-moe` 分层卸载或降档至 `IQ3_M`。

本文从模型底层张量拓扑与注意力机制出发，拆解 GPU 显存与主机内存的精确分摊账单，给出 NVIDIA 独显与 Apple Silicon 的生产级 `llama-server` 参数，以及接入本地编程 Agent（Claude Code Router / Cline）的混合路由配置。

## 为什么叫 35B-A3B 却有 56.8B 总参数与平缓的 KV Cache

许多开发者第一次拉取 `Qwen4-35B-A3B` 时都会疑惑两个问题：第一，明明标称 35B 总参、3B 激活（Active 3B），为什么下载包体积接近 57B 模型？第二，为什么在本地拉起 64k–128k 超长代码上下文时，它的 KV Cache 显存占用反而比上一代 32B 稠密模型小得多？

答案在于 Qwen4 同时解耦了「**矩阵算力**」「**静态记忆查找**」与「**长序列状态保持**」：

| 物理组件 | 参数规模与结构 | 单 Token 激活开销 | 本地推理推荐驻留位置 | 核心工程职责 |
| --- | --- | --- | --- | --- |
| **MoE 推理主干** | ~35B（256 路由专家 + 1 共享专家） | ~3B 活跃参数 | **GPU 显存（VRAM）** | 负责代码合成、多步工具编排与 `low / high / xhigh` 思考链 |
| **混合注意力层** | Gated DeltaNet 线性注意力 + Qwen Sparse Attention | 线性层维持 `O(1)` 固定循环状态 | **GPU 显存（建议 `q8_0` KV）** | 原生支撑 `1,048,576` 上下文，大幅压低长代码仓会话的 KV Cache 增速 |
| **稀疏 N-gram 表（Engram）** | ~20B（张量名 `per_layer_token_embd`） | `O(1)` 词元查表（零矩阵乘） | **主机系统内存（RAM `mmap`）** | 逐层静态事实与冷门 SDK 签名检索，拉高准确率且不消耗 GPU 算力 |
| **多 Token 预测头（MTP）** | ~2B 原生草稿头 | 投机解码多词元并发校验 | **GPU 显存（可选开启）** | 配合 `--spec-type draft-mtp`，无需外挂小草稿模型即可显著提速单并发 `tok/s` |

这套结构带来了两条直接决定本地部署成败的硬件铁律：

1. **吞吐像 3B–7B 小模型，磁盘与总内存像 56.8B 大模型**：Apple M4 Pro 热启动实测可达 **60–77 tok/s**，RTX 4090 单卡可达 **45–70 tok/s**；但如果你强行关闭 `mmap` 或试图把 20B 的 `per_layer_token_embd` 表塞进显卡，仅这张静态查找表就要吞掉约 **10.7–11.5 GiB**，24GB 显卡当场崩溃。
2. **混合线性注意力让 24GB 显卡真正跑得起 64k+ 代码仓**：传统稠密 32B–35B 模型在 FP16 KV Cache 下开到 64k 上下文往往要额外吃掉 10+ GiB 显存；而 Qwen4 中大量 Gated DeltaNet 层只保留固定大小的循环状态矩阵，仅稀疏/全局注意力层产生增长型 KV Cache。开启 Flash Attention 与 8-bit KV 量化（`-fa on -ctk q8_0 -ctv q8_0`）后，64k 上下文的额外 KV 显存可控制在 **~1.5–2.2 GiB** 以内。

![Qwen4-35B-A3B 在 16GB 独显、24GB RTX 4090 与 36GB Apple Silicon 上的显存与主机内存分配对比图](/images/articles/qwen4-35b-a3b-hardware-fit.png)

## 16GB / 24GB 独显与 Mac 统一内存量化选型表

先区分磁盘下载体积与运行时显存：**原生无损 BF16**（如 Hugging Face 原仓或 `ollama run qwen4:35b-a3b-bf16`）磁盘体积约 **114 GB**；**4-bit 均衡量化**（`Q4_K_M` / `ollama run qwen4:35b-a3b`）总文件体积约 **35–37 GB**（含约 21–23 GiB MoE 权重 + 约 11 GiB 量化 Engram 表 + MTP 头）。针对至少预留 32k–64k 编码上下文的本地 Agent 场景，各档硬件选型如下：

| 量化档位 | 磁盘总体积 | GPU 显存占用（MoE + `q8_0` KV） | 主机系统内存（Engram `mmap`） | 适配硬件档位 | 精度表现与工程建议 |
| --- | --- | --- | --- | --- | --- |
| **BF16 原生无损** | ~114 GB | ~72+ GiB（全载） | ≥ 32 GiB | 双卡 A100/H100 · Mac Studio 128GB | 企业内网 vLLM / SGLang 高并发研发底座 |
| **标准 `Q4_K_M` GGUF** | ~35–37 GB | **20.6 – 23.0 GiB** | **≥ 16 GiB 空闲（推荐 32GB 整机）** | RTX 3090 / 4090 (24GB) · Mac 48GB+ | 24GB 单卡余量偏紧，开 64k 必须加 `--n-cpu-moe 3` |
| **Unsloth `UD-IQ4_XS`（主力推荐）** | ~31–33 GB | **17.5 – 19.5 GiB** | **≥ 16 GiB 空闲（推荐 32GB 整机）** | **RTX 3090 / 4090 (24GB) · Mac 36GB+** | **24GB 单卡最优甜点**：动态保护高敏感注意力层，保留约 95.2% BF16 基准表现，稳开 64k 上下文 |
| **`UD-IQ4_XS` + MoE 混合卸载** | ~31–33 GB | **13.5 – 14.8 GiB** | **≥ 32 GiB 双通道 DDR5** | RTX 4060 Ti 16GB / 4080 16GB | 用 `--n-cpu-moe 14` 将部分专家层移入高频 DDR5，保住 4-bit 代码重构质量 |
| **`IQ3_M` / `UD-IQ3_XXS`** | ~26–28 GB | **13.5 – 15.2 GiB** | **≥ 16 GiB 空闲** | 16GB 独显（DDR4 老平台）· Mac 24GB | 16GB 独显纯显存免卸载底线档；超长跨文件修改准确率较 IQ4 略降 |

## 生产级 llama-server 与 Apple Silicon 避坑命令

社区里 90% 的部署翻车——要么启动直接报 `CUDA error: out of memory`，要么跑了十几轮对话后生成速度从 50 tok/s 暴跌到 2.5 tok/s——都源于漏加显存边界控制参数。以下三套命令均已补齐 GPU 层加载（`-ngl 999`）与 KV 量化标志。

### 1. 24GB 独显（RTX 3090 / 4090）64k 上下文满血方案

```bash
llama-server \
  -m Qwen4-35B-A3B-UD-IQ4_XS.gguf \
  -ngl 999 \
  -fa on -ctk q8_0 -ctv q8_0 \
  --load-mode mmap \
  -ot "per_layer_token_embd=CPU" \
  --n-cpu-moe 2 \
  --ctx-size 65536 \
  --spec-type draft-mtp \
  --port 8012
```

- **`-ngl 999`**：显式声明把除 `-ot` 与 `--n-cpu-moe` 指定外的所有层全部推上 GPU（避免部分编译版 `llama.cpp` 默认 `-ngl 0` 导致全走 CPU）。
- **`-fa on -ctk q8_0 -ctv q8_0`**：启用 Flash Attention 并将 Key/Value Cache 量化为 8-bit，几乎无损代码精度，同时把 64k 上下文的 KV 显存再砍半。
- **`--load-mode mmap` + `-ot "per_layer_token_embd=CPU"`**：双保险将 20B 稀疏 Engram 查找表钉在主机内存按需映射，绝不占用 GPU VRAM。
- **`--n-cpu-moe 2` + `--spec-type draft-mtp`**：把 2 层 MoE 专家留在系统内存做安全垫，同时激活内置 2B MTP 投机解码头，兼顾零 OOM 与单流极速生成。

### 2. 16GB 独显 + 32GB/64GB DDR5 台式机混合卸载方案

在 RTX 4060 Ti 16GB 或 RTX 4080 16GB 上，先去 **NVIDIA 控制面板 → 管理 3D 设置 → 将「CUDA - 系统内存回退策略（Sysmem Fallback Policy）」设为「偏好无系统内存回退」**（防止显存轻微越界时 Windows 驱动偷偷把活跃注意力层交换到 PCIe 总线上导致卡死），随后执行：

```bash
llama-server \
  -m Qwen4-35B-A3B-UD-IQ4_XS.gguf \
  -ngl 999 \
  -fa on -ctk q8_0 -ctv q8_0 \
  --load-mode mmap \
  -ot "per_layer_token_embd=CPU" \
  --n-cpu-moe 14 \
  --ctx-size 32768 \
  --port 8012
```

如果你的 16GB 显卡插在老款单通道或低频 DDR4 主板上，CPU 专家层会成为带宽瓶颈，此时把模型换成 `Qwen4-35B-A3B-IQ3_M.gguf` 并将 `--n-cpu-moe` 降为 `0`～`2` 体感更流畅。

### 3. Apple Silicon（36GB / 48GB+ Mac）统一内存专属调优与 Ollama 版本要求

在 MacBook Pro / Mac Studio（M3/M4 Pro & Max）上跑 Qwen4-35B-A3B 有两条与 PC 截然不同的第一性原理：

1. **切勿在 Mac 上使用 `--n-cpu-moe`**：Apple Silicon 是统一内存架构，CPU 与 Metal GPU 访问的是同一池物理内存。在 Mac 上加 `--n-cpu-moe` 不会省下半兆内存，只会把本该跑在 273–546 GB/s 高带宽 Metal 核上的专家层强行降级到 CPU 核。
2. **先解锁 macOS 默认有线显存上限**：macOS 默认只允许 Metal 锁定约 70%–75% 物理内存（36GB 机型默认上限约 27 GB，装不下 ~31.5 GiB 的 `MoE + Engram + KV` 总池）。在 36GB Mac 上启动前先给操作系统留出约 5–6 GB，临时抬高 Metal 分配上限（重启后自动恢复默认；48GB 机型可设为 `40960`）：

```bash
# 36GB Apple Silicon 解锁约 30 GiB Metal 有线内存（48GB Mac 可改为 40960）
sudo sysctl iogpu.wired_limit_mb=30720

# 原生 Metal 满血启动（无需 --n-cpu-moe）
llama-server \
  -m Qwen4-35B-A3B-UD-IQ4_XS.gguf \
  -ngl 999 \
  -fa on -ctk q8_0 -ctv q8_0 \
  --load-mode mmap \
  --ctx-size 65536 \
  --spec-type draft-mtp \
  --port 8012
```

如果你在 36GB+ Mac 或大显存 Linux 工作站上追求一行命令开箱即用，先把 **Ollama 升级至 `0.40.21` 或更高版本**（旧版本无法识别 Qwen4 混合 Gated DeltaNet + Engram 张量图），然后直接拉起官方 4-bit 镜像（约 35–37 GB）：

```bash
ollama --version   # 确认 >= 0.40.21
ollama run qwen4:35b-a3b
```

## 最后一公里：接入 Claude Code Router / Cline 组建本地 + 云端混合编程栈

本地 `llama-server` 在 `http://127.0.0.1:8012/v1` 跑通后，最高效的工程用法不是“彻底不用云端旗舰模型”，而是**双层分流**：把高频耗配额的代码仓全量扫描、子 Agent 检索、单测脚手架和常规日志排障全部导向本地 `$0` 的 `Qwen4-35B-A3B`，把云端 **Claude Opus 5.6 / Sonnet 5.6** 的 5 小时与 7 天周配额留给最棘手的跨模块架构设计。

- **Cline / Continue / Roo Code 等 IDE 插件**：将 Provider 选为 `OpenAI Compatible`，`Base URL` 填入 `http://127.0.0.1:8012/v1`，`API Key` 填任意非空字符串（如 `local-qwen4`），模型 ID 填当前加载的 GGUF 名称，上下文上限设为 `65536`。
- **Claude Code Router（`~/.claude-code-router/config.json`）双层路由参考模板**：

```json
{
  "Providers": [
    {
      "name": "local-qwen4",
      "api_base_url": "http://127.0.0.1:8012/v1/chat/completions",
      "api_key": "local-no-key",
      "models": ["qwen4-35b-a3b"]
    },
    {
      "name": "anthropic",
      "api_base_url": "https://api.anthropic.com/v1/messages",
      "api_key": "$ANTHROPIC_API_KEY",
      "models": ["claude-sonnet-5-6", "claude-opus-5-6"]
    }
  ],
  "Router": {
    "default": "anthropic,claude-sonnet-5-6",
    "background": "local-qwen4,qwen4-35b-a3b",
    "think": "anthropic,claude-opus-5-6",
    "longContext": "local-qwen4,qwen4-35b-a3b"
  }
}
```

## 本地 Qwen4-35B-A3B vs 2026 年 12 月云端模型真实月度账单

按重度 AI 编程工作流标准基线（**日均 2,500 万原始 Token × 22 个活跃工作日 = 月均 5.5 亿 Token，85% 提示词缓存命中率、13% 新增输入、2% 输出与思考占比**，与 [T Salon 成本计算器](/calculator/) 算式完全一致），五大方案的真实月度支出对比如下：

| 部署 / API 方案 | 核心架构与编码基准 | 硬件门槛或配额约束 | 5.5 亿 Token/月（85% 缓存）真实支出 | 最匹配的工程定位 |
| --- | --- | --- | --- | --- |
| **Qwen4-35B-A3B（本地 Apache 2.0）** | 56.8B 总参 / 3B 激活 · DeepSWE v1.1 **61.8** | 已有 24GB 独显或 36GB+ Mac（45–77 tok/s） | **~$0 API 费**（仅数美元电费；切忌单为省 API 新购显卡） | 代码不出内网、后台子 Agent 无限读仓、高频本地测试修复循环 |
| **DeepSeek V4.1 Flash-1214（错峰 API）** | 552B MoE（8B/16B 激活）· 1M 窗口 | 零本地硬件 · 错峰及周末全天 5 折 | **$18.73 / 月**（标准峰时 $37.46 / 月） | 无大显存机器、要求 1,000+ tok/s 极速吞吐的 CI 批跑与 PR 预审 |
| **Google Gemini Helium（API）** | 1,048,576 统一窗口 · 五档可控思考 | 按量 API 极速分层（$1.50 / $0.075 / $7.50） | **$224.81 / 月** | 百万词元整仓扫描、多模态截图联调与高并发轻量工单 |
| **Claude Sonnet 5.6（API / $100 Max）** | 常开自适应思考 · 1M 平价无悬崖 | 订阅受 5h 滑动窗口 + 7d 周配额约束 | API 等效 **$299.75 / 月**（订 $100 Max 立省 67%） | 日常主力 IDE 交互编码、前端组件合成与多步 MCP 编排 |
| **Claude Opus 5.6（API / $200 Ultra）** | Terminal-Bench 4.1 **73.0%** · 1M 平价 | $200 Ultra 对认证账号免除 5h 滑动上限 | API 等效 **$599.50 / 月**（同负载 GPT-6.3 Astra ≤272k 为 $1,199，>272k 悬崖跳至 $2,178） | 高复杂度跨模块重构与根因排障（详见 [Opus 5.6 vs GPT-6.3 Astra 实算对比](/compare/claude-opus-5-6-vs-gpt-6-3-astra/)） |

如果你正在使用 Claude Pro / Max 订阅，把本地 `Qwen4-35B-A3B` 设为后台检索模型后，可配合 [Claude 周限额配速诊断器](/whenreset/claude-weekly-pacing/) 观察 7 天周预算消耗斜率——通常能把云端旗舰额度续航直接延长 1.8～2.5 倍。

## 公开证据与待验边界（Public Evidence vs. Unknowns）

为便于研发团队做严谨技术评审，以下明确划分截至 2026 年 12 月 26 日已核实的一级公开事实与仍需按业务实测的未知边界：

| 评审维度 | 已核实的公开证据（Verified Public Evidence） | 待验证或未知边界（Unknowns & Unverified） |
| --- | --- | --- |
| **许可与张量拓扑** | Apache 2.0 许可；35B MoE（256 路由 + 1 共享，~3B 激活）+ 混合 Gated DeltaNet / 稀疏注意力（原生 1M 窗口）+ 20B Engram（`per_layer_token_embd`）+ 2B MTP 头；BF16 约 114 GB，4-bit 约 35–37 GB | 在消费级显卡开启 `q4_0` / `q8_0` KV Cache 且上下文推至 256k–512k 以上时，跨几十个文件的细粒度符号追踪衰减曲线 |
| **运行时与内存映射** | `llama.cpp` 支持 `-ot "per_layer_token_embd=CPU"` 与 `mmap` 将 Engram 固定在主机内存（~10.7–11 GiB）；Ollama `>= 0.40.21` 原生支持 `qwen4:35b-a3b`；Unsloth `UD-IQ4_XS` 适配 24GB 单卡 | 社区非官方“专家剪枝版”（强行砍掉路由专家以塞进 8GB–12GB 显卡的衍生权重）在多语言工具调用与边界条件代码上的隐性退化率 |
| **推理吞吐与微调** | 支持 `low`、`high`（默认）、`xhigh` 思考档位；Apple M4 Pro 热运行实测约 60–77 tok/s | 开启 20B Engram 梯度更新进行本地 QLoRA / 全参微调时的真实峰值显存开销及多卡 PCIe 同步损耗 |
