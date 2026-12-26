---
title: "Qwen4-35B-A3B Local GGUF & VRAM Guide: Why a 3B-Active Model Weighs 56.8B"
summary: "Alibaba's Apache 2.0 Qwen4-35B-A3B activates ~3B parameters per token yet totals 56.8B due to its 20B sparse Engram table. Get exact VRAM/RAM sizing for 16GB/24GB GPUs and Apple Silicon, llama-server flags, and coding-agent routing configs."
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
coverAlt: Qwen4-35B-A3B 56.8B memory architecture split across GPU VRAM and host RAM mmap
featured: true
draft: false
translationStatus: reviewed
translationOf: qwen4-35b-a3b-gguf-vram-engram-guide
tldr:
  - "Although Qwen4-35B-A3B activates ~3B parameters per token (256 routed + 1 shared expert), the complete checkpoint totals ~56.8B parameters (35B MoE core + 20B sparse Engram lookup table per_layer_token_embd + 2B MTP draft head): ~114 GB on disk in raw BF16, or ~35–37 GB in 4-bit GGUF/Ollama."
  - "Because Qwen4 interleaves Gated DeltaNet linear attention (O(1) recurrent state) with Qwen Sparse Attention across its native 1,048,576-token window, KV cache VRAM grows far slower than on dense 35B models—fitting 64k context easily on a 24GB GPU with -fa on -ctk q8_0 -ctv q8_0."
  - "In llama.cpp, the 20B Engram table memory-maps (mmap) to host system RAM (~10.7–11 GiB) with zero GPU VRAM cost. On a 24GB GPU (RTX 3090 / 4090), pair Unsloth Dynamic UD-IQ4_XS (~95.2% BF16 fidelity) with -ngl 999 --n-cpu-moe 2."
  - "On Apple Silicon unified memory, NEVER pass --n-cpu-moe (CPU and Metal share the same physical DRAM); instead unlock wired Metal memory via sudo sysctl iogpu.wired_limit_mb=30720 on 36GB Macs and pass -ngl 999 (60–77 tok/s on M4 Pro). Ollama requires version >= 0.40.21."
faq:
  - question: "Why does Qwen4-35B-A3B weigh 56.8B total parameters (~114 GB in BF16) when its name says 35B-A3B?"
    answer: "35B refers to the Mixture-of-Experts reasoning core (256 routed experts + 1 shared expert), and A3B means ~3B parameters activate per token. Alongside that backbone, the checkpoint includes a ~20B per-layer sparse N-gram lookup table (Engram, stored under tensor per_layer_token_embd for O(1) zero-matmul API and factual recall) plus a ~2B Multi-Token Prediction (MTP) speculative head. Unquantized BF16 therefore takes ~114 GB on disk, while balanced 4-bit GGUF and Ollama builds take ~35–37 GB."
  - question: "How do I run Qwen4-35B-A3B reliably on a 16GB VRAM GPU like an RTX 4060 Ti 16GB or RTX 4080?"
    answer: "Standard Q4_K_M demands 20.6–23 GiB of VRAM for the MoE core alone and will OOM immediately on 16GB cards. On a PC with 32GB+ dual-channel DDR5 RAM, run Unsloth UD-IQ4_XS with -ngl 999 -fa on -ctk q8_0 -ctv q8_0 -ot \"per_layer_token_embd=CPU\" --n-cpu-moe 14, and disable NVIDIA driver CUDA Sysmem Fallback so slight VRAM spikes fail fast instead of thrashing over PCIe. On slower DDR4 hosts, drop to a pure-VRAM IQ3_M build."
  - question: "Why shouldn't I use --n-cpu-moe on a 36GB or 48GB Apple Silicon Mac?"
    answer: "On discrete-GPU PCs, --n-cpu-moe moves excess MoE layers out of limited GPU VRAM into host RAM. On Apple Silicon, CPU and Metal GPU share the exact same physical unified DRAM, while Metal enjoys 273–546 GB/s of memory bandwidth. Adding --n-cpu-moe on a Mac saves zero bytes of RAM while forcing expert execution onto slower CPU cores. Instead, raise macOS wired GPU memory with sudo sysctl iogpu.wired_limit_mb=30720 (on 36GB Macs) and run -ngl 999."
  - question: "Is local Qwen4-35B-A3B cheaper than calling DeepSeek V4.1 Flash, Gemini Helium, or Claude Opus 5.6?"
    answer: "If you already own a 24GB GPU or 36GB+ Mac, offloading repo indexing, unit-test scaffolding, and background subagents to local Qwen4-35B-A3B (Apache 2.0, 61.8 on DeepSWE v1.1) stretches your Claude or Codex 5-hour and 7-day subscription quotas by ~2x at near-zero electricity cost. However, do not buy new hardware solely for API savings: at 550M raw tokens/month (85% cache hit), DeepSeek V4.1 Flash off-peak costs just $18.73/month and Gemini Helium costs $224.81/month."
seo:
  title: "Qwen4-35B-A3B GGUF & VRAM Guide: 20B Engram & llama.cpp Flags"
  description: "Why Qwen4-35B-A3B weighs 56.8B total parameters: VRAM and mmap RAM sizing for 16GB/24GB GPUs and Apple Silicon, UD-IQ4_XS vs Q4_K_M, and llama.cpp flags."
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
  - label: "T Salon — AI Coding Token Cost & Subscription Break-Even Calculator"
    url: https://www.tsalon.tech/en/calculator/
---

**Direct Verdict:** Released on December 4, 2026 under the permissive Apache 2.0 license, **Qwen4-35B-A3B** is one of the highest-leverage local coding-agent models shipped to date (native `1,048,576`-token context window, **61.8 on DeepSWE v1.1**)—yet its `35B-A3B` name conceals a major memory-sizing trap. Once you count its **20B sparse Engram N-gram lookup table** and **2B Multi-Token Prediction (MTP) draft head**, the full checkpoint totals **~56.8B parameters** (**~114 GB** on disk in unquantized BF16, or **~35–37 GB** in 4-bit GGUF/Ollama). On a single 24GB GPU (RTX 3090 / 4090), the production sweet spot is **Unsloth `UD-IQ4_XS` + 32GB+ host RAM (`mmap`) + `-fa on -ctk q8_0 -ctv q8_0`**; on a 16GB GPU, standard `Q4_K_M` will immediately trigger CUDA OOM unless you offload MoE layers via `--n-cpu-moe` or step down to `IQ3_M`.

This guide unpacks Qwen4's tensor topology and hybrid linear-sparse attention mechanics, maps exact GGUF quantizations across 16GB/24GB discrete GPUs and Apple Silicon Macs, and provides ready-to-run `llama-server` and coding-agent router configurations.

## Why a 35B-A3B Checkpoint Weighs 56.8B Yet Keeps Long-Context KV Cache Small

Engineers pulling `Qwen4-35B-A3B` for the first time usually run into two surprises: first, why is the download nearly as large as a 57B model when only ~3B parameters activate per token? Second, why does expanding a coding session to 64k–128k context consume far less KV cache VRAM than older dense 32B models?

Both behaviors come from decoupling **matrix compute**, **static factual memory**, and **sequence state retention** into four specialized subsystems:

| Subsystem | Parameter Structure | Per-Token Compute | Recommended Local Residency | Engineering Role |
| --- | --- | --- | --- | --- |
| **Core MoE Backbone** | ~35B (256 routed + 1 shared expert) | ~3B active parameters | **GPU VRAM** | Drives code synthesis, tool calls, and `low / high / xhigh` reasoning loops |
| **Hybrid Attention Stack** | Gated DeltaNet linear attention + Qwen Sparse Attention | Linear blocks hold `O(1)` recurrent state | **GPU VRAM (`q8_0` KV recommended)** | Sustains native `1,048,576` context while dramatically flattening KV cache VRAM growth |
| **Sparse N-gram Table (Engram)** | ~20B (tensor `per_layer_token_embd`) | `O(1)` token lookup (zero matmuls) | **Host System RAM (`mmap`)** | Per-layer static lookup for obscure SDK signatures and facts with zero GPU compute penalty |
| **Multi-Token Prediction Head (MTP)** | ~2B native draft head | Multi-token speculative verification | **GPU VRAM (optional)** | Powers `--spec-type draft-mtp` speculative decoding without loading a separate draft model |

Two hardware design rules follow directly from this layout:

1. **3B-class generation speed, 56.8B-class disk and total memory planning**: Warm generation reaches **60–77 tok/s** on an Apple M4 Pro and **45–70 tok/s** on an RTX 4090. However, if you disable `mmap` or force `per_layer_token_embd` onto the GPU, that 20B lookup table alone consumes **~10.7–11.5 GiB**, crashing a 24GB card before prompt evaluation even begins.
2. **Hybrid linear attention makes 64k+ repo sessions practical on 24GB VRAM**: Where a traditional dense 32B–35B model can burn 10+ GiB of FP16 KV cache at 64k tokens, Qwen4's Gated DeltaNet layers maintain fixed-size recurrent state matrices, materializing growing KV caches only on sparse/full attention layers. Combined with Flash Attention and 8-bit KV quantization (`-fa on -ctk q8_0 -ctv q8_0`), 64k KV cache overhead stays around **~1.5–2.2 GiB**.

![Qwen4-35B-A3B GPU VRAM vs Host RAM allocation bars across 16GB GPU, 24GB RTX 4090, and 36GB Apple Silicon](/images/articles/qwen4-35b-a3b-hardware-fit.png)

## Disk, VRAM & Host RAM Sizing Matrix (16GB / 24GB GPUs & Apple Silicon)

Be careful not to confuse disk footprint with GPU VRAM footprint: **unquantized BF16** (`Qwen/Qwen4-35B-A3B` or `ollama run qwen4:35b-a3b-bf16`) occupies **~114 GB on disk**, whereas **4-bit GGUF / Ollama default builds** (`Q4_K_M` or `ollama run qwen4:35b-a3b`) occupy **~35–37 GB on disk** (~21–23 GiB MoE core + ~11 GiB quantized Engram table + ~1.2 GiB MTP head). For local coding agents requiring 32k–64k context headroom, size your machine using this matrix:

| Quantization Tier | Disk Footprint | GPU VRAM (MoE + `q8_0` KV) | Host System RAM (Engram `mmap`) | Target Hardware | Fidelity & Workload Guidance |
| --- | --- | --- | --- | --- | --- |
| **Native BF16** | ~114 GB | ~72+ GiB (full load) | ≥ 32 GiB | Dual A100/H100 · Mac Studio 128GB | High-concurrency internal vLLM / SGLang team servers |
| **Standard `Q4_K_M` GGUF** | ~35–37 GB | **20.6 – 23.0 GiB** | **≥ 16 GiB free (32GB+ host RAM)** | RTX 3090 / 4090 (24GB) · Mac 48GB+ | Leaves minimal 24GB VRAM buffer; add `--n-cpu-moe 3` for 64k stability |
| **Unsloth `UD-IQ4_XS` (Recommended)** | ~31–33 GB | **17.5 – 19.5 GiB** | **≥ 16 GiB free (32GB+ host RAM)** | **RTX 3090 / 4090 (24GB) · Mac 36GB+** | **24GB single-GPU sweet spot**: protects sensitive attention weights (~95.2% BF16 fidelity) with clean 64k headroom |
| **`UD-IQ4_XS` + Hybrid MoE Offload** | ~31–33 GB | **13.5 – 14.8 GiB** | **≥ 32 GiB dual-channel DDR5** | RTX 4060 Ti 16GB / 4080 16GB | Pair with `--n-cpu-moe 14` to retain 4-bit refactor quality on 16GB cards |
| **`IQ3_M` / `UD-IQ3_XXS`** | ~26–28 GB | **13.5 – 15.2 GiB** | **≥ 16 GiB free** | 16GB GPU (older DDR4 PC) · Mac 24GB | Zero-offload baseline for 16GB VRAM; slight accuracy dip on multi-file edits |

## Production llama-server & Apple Silicon Commands (Zero OOM)

Nearly every community bug report—either instant `CUDA error: out of memory` on startup or throughput collapsing from 50 tok/s to 2.5 tok/s mid-refactor—comes from omitting explicit layer-offload (`-ngl 999`), tensor placement (`-ot`), or KV quantization flags.

### 1. Optimal 24GB NVIDIA GPU Command (RTX 3090 / 4090 at 64k Context)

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

- **`-ngl 999`**: Explicitly pushes all eligible backbone and attention layers to the GPU (preventing prebuilt `llama.cpp` binaries that default to `-ngl 0` from silently running on CPU).
- **`-fa on -ctk q8_0 -ctv q8_0`**: Enables Flash Attention with 8-bit quantized K/V caches, cutting long-context cache VRAM roughly in half with negligible coding quality loss.
- **`--load-mode mmap` + `-ot "per_layer_token_embd=CPU"`**: Pins the 20B sparse Engram table to host RAM via `mmap`, keeping 100% of those ~11 GiB out of GPU VRAM.
- **`--n-cpu-moe 2` + `--spec-type draft-mtp`**: Leaves two MoE expert blocks in host RAM as a 64k safety cushion while activating the built-in 2B speculative head for fast single-stream generation.

### 2. Hybrid Offload for 16GB NVIDIA GPUs + 32GB/64GB DDR5 RAM

On Windows machines with an RTX 4060 Ti 16GB or RTX 4080 16GB, first open **NVIDIA Control Panel → Manage 3D Settings → set `CUDA - Sysmem Fallback Policy` to `Prefer No Sysmem Fallback`** (so a minor VRAM overrun fails cleanly instead of silently swapping active attention tensors across PCIe at 2 tok/s). Then launch:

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

If your 16GB GPU lives in an older single-channel or low-clock DDR4 system, host RAM bandwidth will bottleneck CPU-offloaded experts; switch to `Qwen4-35B-A3B-IQ3_M.gguf` with `--n-cpu-moe 0` instead.

### 3. Apple Silicon macOS (36GB / 48GB+ Unified Memory) & Ollama >= 0.40.21

Running `Qwen4-35B-A3B` on an M3/M4 Pro or Max follows two first-principles rules that differ sharply from discrete-GPU PCs:

1. **Never pass `--n-cpu-moe` on Apple Silicon**: Because CPU and Metal GPU cores address the exact same unified DRAM pool, `--n-cpu-moe` saves zero bytes of physical memory while demoting expert execution off 273–546 GB/s Metal cores onto slower CPU cores.
2. **Raise macOS wired Metal memory before loading 31+ GiB working sets**: By default, macOS caps wired GPU allocations at ~70%–75% of physical RAM (~27 GB on a 36GB MacBook Pro—just shy of `~18 GiB MoE + ~11 GiB Engram + ~2 GiB KV`). Reserve ~5–6 GB for macOS and raise the Metal wired limit temporarily (resets automatically on reboot; use `40960` on 48GB Macs):

```bash
# Unlock ~30 GiB wired Metal pool on a 36GB Mac (use 40960 on 48GB Macs)
sudo sysctl iogpu.wired_limit_mb=30720

# Native Metal launch — keep all MoE layers on Metal (-ngl 999, NO --n-cpu-moe)
llama-server \
  -m Qwen4-35B-A3B-UD-IQ4_XS.gguf \
  -ngl 999 \
  -fa on -ctk q8_0 -ctv q8_0 \
  --load-mode mmap \
  --ctx-size 65536 \
  --spec-type draft-mtp \
  --port 8012
```

Prefer a one-line setup on a 36GB+ Mac or 32GB+ Linux workstation? Make sure **Ollama is updated to `0.40.21` or newer** (older releases lack Qwen4's hybrid Gated DeltaNet + Engram graph support), then pull the default ~35–37 GB 4-bit tag:

```bash
ollama --version   # Verify >= 0.40.21
ollama run qwen4:35b-a3b
```

## Wiring Local Qwen4 into Claude Code Router & IDE Coding Agents

Once `llama-server` is listening on `http://127.0.0.1:8012/v1`, the highest-ROI workflow is not replacing frontier cloud models altogether—it is **two-tier routing**: send high-volume repo exploration, subagent search, unit-test scaffolding, and routine lint fixes to local `$0` `Qwen4-35B-A3B`, preserving your **Claude Opus 5.6 / Sonnet 5.6** 5-hour and 7-day quota windows for deep multi-module architecture.

- **Cline / Continue / Roo Code**: Select `OpenAI Compatible`, set `Base URL` to `http://127.0.0.1:8012/v1`, pass any non-empty `API Key` (for example `local-qwen4`), and set max context to `65536`.
- **Claude Code Router (`~/.claude-code-router/config.json`) hybrid routing template**:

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

## Local Qwen4-35B-A3B vs. December 2026 Cloud Coding APIs: Exact Monthly Math

Using the standard heavy agentic baseline from the [T Salon Cost Calculator](/en/calculator/) (**25M raw tokens/day × 22 active coding days = 550M tokens/month at an 85% prompt cache hit rate, 13% fresh input, and 2% output + thinking share**), here is how local inference compares against every December 2026 cloud tier:

| Deployment / API Tier | Architecture & Coding Benchmark | Hardware or Quota Constraint | Real Monthly Spend (550M Raw · 85% Cache) | Best Engineering Role |
| --- | --- | --- | --- | --- |
| **Qwen4-35B-A3B (Local Apache 2.0)** | 56.8B total / 3B active · DeepSWE v1.1 **61.8** | Existing 24GB GPU or 36GB+ Mac (45–77 tok/s) | **~$0 API bill** ($2–$6 electricity; do not buy new GPUs solely for API ROI) | Air-gapped repos, unlimited background subagents, local test-fix loops |
| **DeepSeek V4.1 Flash-1214 (Off-Peak)** | 552B MoE (8B/16B active) · 1M context | Zero local GPU · 50% off-peak & weekend discount | **$18.73 / mo** ($37.46 / mo at standard peak) | 1,000+ tok/s CI/CD batch reviews and PR triage without local hardware |
| **Google Gemini Helium (API)** | 1,048,576 unified window · 5 thinking levels | Ultra-fast metered API ($1.50 / $0.075 / $7.50) | **$224.81 / mo** | Full-monorepo 1M scans, multimodal UI debugging, high-QPS ticket workers |
| **Claude Sonnet 5.6 (API / $100 Max)** | Always-on adaptive thinking · flat 1M window | Subscriptions enforce 5h rolling + 7d weekly caps | **$299.75 / mo** API value ($100 Max saves 67%) | Primary daily IDE coding, frontend UI synthesis, multi-tool MCP workflows |
| **Claude Opus 5.6 (API / $200 Ultra)** | Terminal-Bench 4.1 **73.0%** · flat 1M window | $200 Ultra removes 5h cap on verified accounts | **$599.50 / mo** API value (vs GPT-6.3 Astra $1,199 ≤272k or $2,178 >272k cliff) | Hardest multi-file refactors & root-cause debugging (see [Opus 5.6 vs GPT-6.3 Astra](/en/compare/claude-opus-5-6-vs-gpt-6-3-astra/)) |

If you pair a Claude Pro or Max seat with local `Qwen4-35B-A3B` background routing, check your 7-day burn slope in our [Claude Weekly Pacing Diagnostic](/en/whenreset/claude-weekly-pacing/)—offloading background exploration typically extends weekly frontier quota endurance by 1.8x to 2.5x.

## Public Evidence vs. Unknowns

To separate verified primary specifications from claims that still require team-specific validation as of December 26, 2026:

| Evaluation Area | Verified Public Evidence | Unknowns & Unverified Claims |
| --- | --- | --- |
| **License & Tensor Layout** | Apache 2.0 license; ~56.8B total checkpoint (35B MoE with 256 routed + 1 shared expert, ~3B active/token; hybrid Gated DeltaNet + Qwen Sparse Attention 1M context; 20B Engram `per_layer_token_embd`; 2B MTP head); ~114 GB BF16, ~35–37 GB 4-bit | Exact cross-file symbol-tracking degradation beyond 256k–512k context when paired with `q4_0` or `q8_0` quantized KV caches on consumer GPUs |
| **Runtime & Memory Mapping** | `llama.cpp` pins `per_layer_token_embd` to host RAM via `-ot` and `mmap` (~10.7–11 GiB); Ollama `>= 0.40.21` supports `qwen4:35b-a3b`; Unsloth `UD-IQ4_XS` fits 24GB GPUs | Silent tool-calling and edge-case coding regressions on unofficial community "expert-pruned" forks built to squeeze into 8GB–12GB GPUs |
| **Throughput & Fine-Tuning** | Configurable `low`, `high` (default), and `xhigh` reasoning modes; ~60–77 tok/s warm throughput on Apple M4 Pro | True peak VRAM footprint and multi-GPU PCIe synchronization overhead during local QLoRA or full fine-tuning with 20B Engram gradients active |
