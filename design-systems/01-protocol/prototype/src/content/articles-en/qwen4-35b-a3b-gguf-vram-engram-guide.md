---
title: "Qwen4-35B-A3B Local GGUF & VRAM Guide: Why a 3B-Active Model Weighs 56.8B"
summary: "Alibaba's Apache 2.0 Qwen4-35B-A3B activates just 3B parameters per token yet totals 56.8B due to its 20B sparse Engram table. Here is exact VRAM and host RAM sizing for 16GB/24GB GPUs and Apple Silicon, plus llama.cpp offload flags."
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
coverAlt: Qwen4-35B-A3B 56.8B memory architecture split across GPU VRAM and host RAM mmap
featured: true
draft: false
translationStatus: reviewed
translationOf: qwen4-35b-a3b-gguf-vram-engram-guide
tldr:
  - "Although Qwen4-35B-A3B activates roughly 3B parameters per token, the full checkpoint totals ~56.8B parameters: a 35B MoE backbone, a 20B sparse N-gram lookup table (Engram), and a 2B Multi-Token Prediction (MTP) head."
  - "By default, llama.cpp memory-maps (mmap) the 20B Engram table to host system RAM (~10.7–11 GiB) rather than GPU VRAM—yet a standard Q4_K_M MoE core still requires ~20.6–23 GiB VRAM, causing immediate OOM crashes on 16GB GPUs."
  - "On a single 24GB GPU (RTX 3090 / 4090), Unsloth Dynamic UD-IQ4_XS (~95.2% BF16 fidelity) is the sweet spot, leaving enough VRAM headroom for 32k–64k coding context; alternatively, add --n-cpu-moe 2 to offload a few expert layers."
  - "On Apple Silicon, unified memory pools both MoE and Engram together (~33–36 GiB for Q4_K_M), making 36GB+ M3/M4 Pro and Max machines ideal (60–77 tok/s), while 18GB–24GB Macs should drop to IQ3_M or IQ2_XS."
faq:
  - question: "Why does Qwen4-35B-A3B have 56.8B total parameters when its name says 35B-A3B?"
    answer: "35B refers to the Mixture-of-Experts reasoning backbone and A3B indicates ~3B active parameters per token. On top of that core, the checkpoint ships a ~20B per-layer sparse N-gram lookup table (Engram) that boosts factual and API recall with near-zero matrix compute, plus a ~2B Multi-Token Prediction speculative head."
  - question: "Can I run Qwen4-35B-A3B GGUF on a 16GB VRAM GPU like an RTX 4060 Ti 16GB or RTX 4080?"
    answer: "Not with a full GPU-resident Q4_K_M build, which needs 20.6–23 GiB of VRAM for the MoE backbone alone. On a 16GB card, either choose an IQ3_M /UD-IQ3_XXS quant, or keep UD-IQ4_XS while passing --n-cpu-moe 10 to 14 in llama.cpp on a desktop with at least 32GB of fast DDR5 RAM."
  - question: "Should I pick Q4_K_M or Unsloth UD-IQ4_XS for a 24GB RTX 3090 or RTX 4090?"
    answer: "Pick Unsloth UD-IQ4_XS for real coding-agent work. Standard Q4_K_M leaves almost zero VRAM margin on a 24GB card once your agent expands its KV cache past 32k tokens. UD-IQ4_XS preserves sensitive attention weights while compressing redundant MoE experts, retaining ~95.2% of BF16 accuracy with comfortable 64k context headroom."
  - question: "Is running Qwen4-35B-A3B locally cheaper than calling DeepSeek V4.1 Flash or Claude Sonnet 5.6?"
    answer: "If you already own a 24GB GPU or 36GB+ Mac—or require strict air-gapped code privacy—local inference under Apache 2.0 costs virtually $0 per month. However, do not buy new hardware solely to save API bills: at 25M tokens/day (85% cache hit), DeepSeek V4.1 Flash off-peak costs just $18.73/month."
seo:
  title: "Qwen4-35B-A3B GGUF & VRAM Guide: 20B Engram RAM & Benchmarks"
  description: "Why Qwen4-35B-A3B weighs 56.8B total parameters: VRAM and mmap RAM sizing for 16GB/24GB GPUs and Mac, Q4_K_M vs UD-IQ4_XS quants, and llama.cpp offload flags."
  noindex: false
citations:
  - label: "Unsloth — Qwen4-35B-A3B Dynamic GGUF & Local Deployment Docs"
    url: https://unsloth.ai/docs/models/qwen4
  - label: "Hugging Face — unsloth/Qwen4-35B-A3B-GGUF Repository"
    url: https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF
  - label: "Hugging Face — ggml-org/Qwen4-35B-A3B-GGUF Repository"
    url: https://huggingface.co/ggml-org/Qwen4-35B-A3B-GGUF
  - label: "T Salon — AI Coding Token Cost & Subscription Break-Even Calculator"
    url: https://www.tsalon.tech/en/calculator/
---

**Direct Verdict:** Released under the permissive Apache 2.0 license in early December 2026, **Qwen4-35B-A3B** is one of the strongest local coding-agent models available today (native 1M context window, **61.8 on DeepSWE v1.1**)—but its name hides a major hardware sizing trap. Counting its **20B sparse Engram N-gram lookup table** and **2B Multi-Token Prediction (MTP) head**, the full checkpoint weighs **~56.8B parameters**. On a 24GB GPU (RTX 3090 / 4090), pair **Unsloth `UD-IQ4_XS`** with 32GB+ host RAM (`mmap`); on a 16GB GPU, standard `Q4_K_M` will immediately trigger CUDA OOM unless you offload MoE layers via `--n-cpu-moe` or step down to `IQ3_M`.

This guide breaks down how memory splits across GPU VRAM and system RAM, maps exact GGUF quantizations to consumer GPUs and Apple Silicon Macs, and clearly separates verified specifications from unverified community claims.

## Why a "35B-A3B" Checkpoint Actually Totals 56.8B Parameters

Developers pulling `Qwen4-35B-A3B` for the first time are often surprised when the raw BF16 download and GGUF shards look far larger than a standard 35B model. That happens because Qwen4 decouples active matrix compute from static factual lookup across three distinct components:

| Component | Parameter Count | Per-Token Compute | Default Local Residency | Engineering Role |
| --- | --- | --- | --- | --- |
| **MoE Reasoning Backbone** | ~35B | ~3B active parameters | **GPU VRAM** | Drives code synthesis, multi-step tool calls, and `low / high / xhigh` thinking loops |
| **Sparse N-gram Table (Engram)** | ~20B | O(1) sparse lookup (no matmul) | **Host System RAM (`mmap`)** | Per-layer token embedding recall that improves API and factual accuracy without slowing generation |
| **Multi-Token Prediction Head (MTP)** | ~2B | Speculative draft head | **GPU VRAM (optional)** | Enables `--spec-type draft-mtp` speculative decoding for higher single-stream tok/s |

This hybrid layout explains why Qwen4-35B-A3B behaves like two different model classes at once: **it generates tokens at 3B–7B speeds (60–77 tok/s warm on an Apple M4 Pro, 40–70 tok/s on desktop GPUs), yet demands 56.8B-class disk and memory planning.**

If your runtime tries to force the 20B Engram table into GPU VRAM instead of leaving it memory-mapped in host RAM (~10.7–11 GiB), even a 24GB RTX 4090 runs out of memory before processing your first prompt.

## VRAM & System RAM Sizing Table (16GB / 24GB GPUs & Apple Silicon)

For local coding assistants (Claude Code Router, Cline, Continue, or local OpenAI-compatible endpoints) where you need at least 32k–64k tokens of KV cache headroom, use the following hardware matrix:

| Quantization Tier | GPU VRAM Needed (MoE + Base KV) | Host System RAM (Engram `mmap`) | Target Hardware | Fidelity & Recommended Workload |
| --- | --- | --- | --- | --- |
| **Native BF16 / FP16** | ~70+ GiB (full load) | 32 GiB+ | Dual A100/H100 · Mac Studio 128GB | High-concurrency vLLM / SGLang internal team servers |
| **Standard `Q4_K_M` GGUF** | **20.6 – 23.0 GiB** | **≥ 16 GiB free (32GB+ host RAM)** | RTX 3090 / 4090 (24GB) · Mac 36GB/48GB+ | Tight on 24GB VRAM past 32k context; add `--n-cpu-moe 2` or `3` for stability |
| **Unsloth `UD-IQ4_XS` (Recommended)** | **17.5 – 19.5 GiB** | **≥ 16 GiB free (32GB+ host RAM)** | **RTX 3090 / 4090 (24GB) · Mac 32GB/36GB+** | **Best 24GB single-GPU build**: preserves ~95.2% of BF16 accuracy with comfortable 64k KV cache headroom |
| **`IQ3_M` / `UD-IQ3_XXS`** | **13.5 – 15.5 GiB** | **≥ 16 GiB free** | RTX 4060 Ti 16GB / 4080 16GB · Mac 24GB | Pure-VRAM baseline for 16GB GPUs; slight accuracy drop on deep multi-file refactors |
| **`IQ2_XS` or `Q4` + CPU MoE Offload** | **10.0 – 14.0 GiB** | **≥ 32 GiB system RAM (DDR5 preferred)** | 12GB–16GB GPU + 32GB/64GB PC · Mac 18GB/24GB | Trades DDR5 RAM bandwidth for higher weight precision on mid-range GPUs |

> **Apple Silicon Unified Memory Note:** On MacBook Pro and Mac Studio, CPU and GPU share a single unified memory pool. Because both the `~21 GiB MoE core` and the `~11 GiB Engram table` live inside that same physical RAM alongside macOS and KV cache (~33–36 GiB total), **18GB and 24GB Macs cannot fit `Q4_K_M`** and must use `IQ3` / `IQ2` builds. Conversely, **36GB, 48GB, and 64GB M3/M4 Pro and Max Macs** run `UD-IQ4_XS` effortlessly at 60–77 tokens/sec.

## Production llama.cpp Flags to Prevent OOM Crashes

Two failure modes dominate developer forums: **immediate `CUDA error: out of memory` on startup**, or **generation collapsing to 3 tok/s mid-session** when Windows GPU driver spillover silently swaps active attention layers across PCIe. Both are straightforward to fix in `llama-server`.

### 1. Optimal 24GB GPU Setup (RTX 3090 / 4090 with 64k Context)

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

- **`--load-mode mmap` + `-ot "per_layer_token_embd=CPU"`**: Guarantees the 20B sparse Engram lookup table stays pinned in host RAM via memory mapping instead of consuming GPU VRAM.
- **`--n-cpu-moe 2`**: Keeps two MoE expert blocks in system RAM as an insurance buffer so expanding your KV cache to 64k never triggers driver-level VRAM thrashing. At 16k–32k context on `UD-IQ4_XS`, you can set `--n-cpu-moe 0`.
- **`--spec-type draft-mtp`**: Activates the built-in 2B Multi-Token Prediction speculative head for faster single-user code generation.

### 2. Hybrid Offload for 16GB GPUs with 32GB–64GB DDR5 System RAM

If you run an RTX 4060 Ti 16GB or RTX 4080 16GB and prefer `UD-IQ4_XS` coding quality over aggressive 2-bit/3-bit compression, offload more MoE layers cleanly to dual-channel DDR5:

```bash
llama-server \
  -m Qwen4-35B-A3B-UD-IQ4_XS.gguf \
  --load-mode mmap \
  -ot "per_layer_token_embd=CPU" \
  --n-cpu-moe 12 \
  --ctx-size 32768 \
  --port 8012
```

### 3. Ollama Convenience vs. Granular Control

Community Ollama builds wrap Unsloth dynamic quants (`UD-IQ4_XS`, `Q4_K_M`) for one-command pulls, which works well on 36GB+ Macs or 32GB+ GPUs. On tight 16GB–24GB Linux/Windows cards, however, raw `llama-server` remains noticeably safer because Ollama abstracts away explicit `--n-cpu-moe` and `-ot` tensor-placement overrides.

## Local Qwen4-35B-A3B vs. Cloud Coding APIs: Real Monthly Math

Should you run Qwen4 locally or stick with December 2026 cloud APIs and flat-rate subscriptions? Using the standard heavy agentic workload from the [T Salon Cost Calculator](/en/calculator/) (**25M raw tokens/day × 22 working days = 550M tokens/month at an 85% prompt cache hit rate and 2% output share**), here is how the numbers actually land:

| Deployment Option | Key Coding Benchmarks | Hardware / Rate-Limit Constraint | Real Monthly Spend (550M Raw · 85% Cache) | Best Engineering Fit |
| --- | --- | --- | --- | --- |
| **Qwen4-35B-A3B (Local Apache 2.0)** | DeepSWE v1.1: **61.8** · NL2Repo: **51.7** | Existing 24GB GPU or 36GB+ Mac (40–77 tok/s) | **~$0 API bill** (pennies in electricity; do not buy new hardware solely for ROI) | Air-gapped repos, unlimited local test-fix loops, zero rate-limit anxiety |
| **DeepSeek V4.1 Flash-1214 (Off-Peak API)** | 552B MoE (8B/16B active) · 1M context | Zero local GPU · 50% off-peak & weekend rates | **$18.73 / mo** ($37.46 / mo at peak rates) | High-speed (1,000+ tok/s) CI/CD agents and PR review without owning a 24GB GPU |
| **Claude Sonnet 5.6 (API / $20 Pro / $100 Max)** | Always-on adaptive thinking · flat 1M window | Subscriptions enforce 5h rolling + 7d weekly caps | **$299.75 / mo** API value ($100 Max saves 67%) | Primary daily IDE coding, frontend UI synthesis, and multi-tool orchestration |
| **Claude Opus 5.6 (API / $200 Ultra)** | Terminal-Bench 4.1: **73.0%** | $200 Ultra removes 5h cap for verified accounts | **$599.50 / mo** API value (vs $1,199/mo on GPT-6.3 Astra) | Complex multi-module refactors (see [Opus 5.6 vs GPT-6.3 Astra](/en/compare/claude-opus-5-6-vs-gpt-6-3-astra/)) |

**The pragmatic hybrid setup:** If you already sit in front of a 24GB workstation or a 36GB+ MacBook Pro, route repository indexing, unit-test scaffolding, and routine docstrings to local `Qwen4-35B-A3B`, preserving your Claude or Codex 5-hour and 7-day quota windows for the hardest 20% of architectural changes (track your burn slope with our [Claude Weekly Pacing Diagnostic](/en/whenreset/claude-weekly-pacing/)).

## Public Evidence vs. Unknowns

To keep engineering evaluations grounded in verifiable facts, here is what is publicly confirmed as of December 26, 2026 versus what still requires workload-specific testing:

| Dimension | Verified Public Evidence | Unknowns & Unverified Claims |
| --- | --- | --- |
| **License & Architecture** | Apache 2.0 license; ~56.8B total parameters (35B MoE + 20B sparse Engram table + 2B MTP head, ~3B active/token); native 1M multimodal context | Exact long-context recall degradation curve beyond 128k–256k tokens when combined with 4-bit quantized KV caches on consumer GPUs |
| **GGUF Memory Placement** | Split/dynamic GGUFs published by `ggml-org` and Unsloth; Engram table memory-maps to ~10.7–11 GiB host RAM; `UD-IQ4_XS` fits 24GB GPUs | Silent coding-accuracy regressions on aggressive third-party expert-pruned forks aimed at 8GB–12GB cards |
| **Throughput & Thinking Modes** | Configurable `low`, `high` (default), and `xhigh` reasoning levels; ~60–77 tok/s reported on warm Apple M4 Pro runs | Peak VRAM footprint and multi-GPU communication overhead during local QLoRA or full fine-tuning with Engram state active |
