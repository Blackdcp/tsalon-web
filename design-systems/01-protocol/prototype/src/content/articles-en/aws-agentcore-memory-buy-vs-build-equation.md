---
title: "AWS AgentCore Memory Just Changed the Buy-vs.-Build Equation for Production AI Agents"
summary: "How AWS AgentCore Memory's consumption pricing and per-span cost visibility reset the buy-vs.-build benchmark, how five memory architectures compare across portability and operations, and a ten-session staging drill."
type: insight
publishedAt: 2026-12-29
readingMinutes: 6
author: editorial-team
topics:
  - AI
  - Agent
  - Memory
  - Engineering
  - Architecture
cover: /images/articles/aws-agentcore-memory-buy-vs-build-equation-cover.png
coverAlt: "ASCII topology diagram comparing cloud-native span cost, GB-month pricing, portability, and self-hosted agent memory stacks"
draft: false
allowSingleLocale: true
translationStatus: reviewed
tldr:
  - "AWS AgentCore Memory brings consumption-based ingestion, retrieval, and GB-month storage pricing alongside per-session and per-span cost visibility—turning memory from an opaque side effect into a clear baseline independent stacks must beat."
  - "AgentCore Memory, Mem0, Zep and Graphiti (0.32.x), Letta, and MemOS represent five distinct operating boundaries across cloud lock-in, temporal graph operations, stateful agent servers, and portable REST service layers."
  - "Evaluate portability, lifecycle completeness (validity windows, deletion markers, provenance), and ongoing engineering labor with a ten-session staging drill across provider switches before choosing buy vs. build."
faq:
  - question: "How does AWS AgentCore Memory change the buy-vs.-build decision for agent memory?"
    answer: "By pricing short-term memory on consumption across ingestion, retrieval, and GB-month storage with TTL controls—and exposing near-real-time session, trace, and span cost visibility—AgentCore gives Bedrock-centered AWS teams a transparent managed baseline that any independent memory stack must justify beating on portability or control."
  - question: "What makes a memory export operationally complete when testing multi-cloud or multi-model portability?"
    answer: "Exporting raw facts alone is not enough. A portable memory layer must preserve scopes, validity windows, deletion markers, and provenance when replayed on a second model provider or restored in a separate worker, while providing cost and trace granularity sufficient for incident review."
  - question: "Which engineering costs are most often overlooked when pricing an independent or self-hosted memory layer?"
    answer: "Teams frequently price only infrastructure or API credits while overlooking ongoing people work: adapter maintenance across model and workflow changes, schema and graph migrations (such as Graphiti 0.32.x driver shifts), incident replay, access-review support, and release verification."
seo:
  title: "AWS AgentCore Memory: Buy vs. Build for Production AI Agents"
  description: "Compare AWS AgentCore Memory, Mem0, Zep and Graphiti 0.32.x, Letta, and MemOS on consumption pricing, portability, observability, and a ten-session staging drill."
---

AWS re:Invent 2026 changed the procurement conversation around agent memory. AgentCore Memory is moving short-term memory toward consumption pricing for ingestion, retrieval, and storage per GB-month, with TTL controls. AgentCore Observability Cost Visibility estimates near-real-time spend by session, trace, and span across inference, compute, memory, gateway, and tools. That makes memory a visible line item inside the cloud agent platform rather than an opaque application side effect.

The implication is not that every team should buy cloud-native memory. It is that the burden of building an independent layer now has a clearer price to beat. A Bedrock-centered fleet with AWS-native tools, IAM, and operational ownership may gain a lot from keeping the execution loop and memory in one managed boundary. A multi-model, multi-cloud team may value portability more than integrated billing.

## Five architectural bets

**AgentCore Memory** is the cloud-native option. It fits teams already committed to Bedrock and AgentCore gateways, especially when per-session and per-span cost visibility matters. Verify export, retention, account boundaries, and behavior when a workflow leaves AWS.

**Mem0** is an extraction-led modular layer. Its hybrid vector and graph storage options and user, session, and agent scopes suit an existing runtime that needs a memory component rather than a new agent server. The team still owns write admission, backend operations, filter testing, and hosted-versus-open-source parity.

**Zep and Graphiti** center on temporal knowledge graphs: entities and facts can carry evolving validity windows. The Graphiti 0.32.x line (starting in 0.32.0 and republished in 0.32.1) enforced stricter group-aware UUID lookups and removed the Kuzu driver. That is useful domain structure, but it adds graph operations and upgrade work.

**Letta** takes an OS-inspired approach. A stateful agent pages between core in-context memory blocks and external archival storage through tool calls. It is coherent when Letta owns the agent loop; integration deserves scrutiny when another system owns orchestration, approvals, or retention.

**MemOS** is the independent service-shaped option in this set. Its open-source architecture separates MOS orchestration, MemCube containers, readers, and schedulers, with operations for adding, searching, getting, giving feedback, and chatting through a REST server. The cloud service adds project-scoped keys and filters for user, agent, session, and knowledge-base boundaries. That separation is attractive for teams serving several runtimes, but it does not replace enterprise IAM, legal archival, or approval workflows. Verify open-source and cloud parity on pinned releases, including deletion behavior and export paths.

## A fictional evaluation drill

Call this a synthetic staging exercise, not a vendor benchmark. Pick two candidates and replay the same ten-session workload. In stage one, change the model provider and deployment region; measure how much application code changes and whether scopes survive export. In stage two, mix short-lived preferences with durable case facts; measure ingestion, retrieval, storage, TTL, and tracing cost per session. In stage three, attempt cross-tenant reads, revoke an agent, delete by the supported identifier, and reconstruct the audit trail.

Also place LangSmith Context Hub and LangGraph persistence in the architecture map. Versioned instructions, skills, policies, checkpoints, and memory facts are related but not interchangeable artifacts. A clean design says which system owns each one.

There is a practical portability test hidden in that map. Run a session through a second model provider, then restore it in a separate worker with the same tenant and agent scopes. If the memory layer exports facts but loses validity windows, deletion markers, or provenance, the export is not operationally complete. If the cloud service exposes cost by trace but the independent layer exposes cost as a monthly aggregate, the team should decide whether that resolution is sufficient for incident review.

Teams should also price the people work. Count adapter maintenance, schema migrations, incident replay, access-review support, and release verification. An apparently inexpensive component can become costly when every model or workflow change requires a custom synchronization path. Conversely, an independent service can be unnecessary overhead when the fleet has one cloud, one runtime, and a small set of retention rules.

Write those assumptions into the runbook. Ownership that is clear during procurement often becomes ambiguous during an outage, especially when a managed agent, a model gateway, and a separate memory service each emit partial traces.

The general selection rule is simple: buy the boundary that matches your operating model. Check portability, isolation, lifecycle semantics, observability, upgrade effort, and unit economics with real traces. An operationally defensible architecture is the one your team can explain and re-verify after the model, cloud, or workflow changes.

For companion engineering guides on multi-agent memory modules, open-source upgrade rehearsals, and support-bot API economics, see [Why Agent Swarms Break Stateless Prompts—and the Six Memory Modules Production Teams Actually Need](/en/articles/agent-swarms-six-production-memory-modules/), [Why Enterprise Extensions of Open-Source Agent Memory Frameworks Stall During Upgrades—and How the Stacks Compare](/en/articles/open-source-agent-memory-framework-upgrade-risks/), and [Why Support Bots Still Ask Returning Customers to Repeat Themselves—and How Memory APIs Compare on Effort and Cost](/en/articles/support-bot-memory-apis-effort-and-cost/).
