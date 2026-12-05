# G.R.I.F.F.I.N. — Master Architecture & Research Document
https://linear.app/precision-aii/document/griffin-master-architecture-and-research-document-2addeaee6935

# G.R.I.F.F.I.N.

# Master architecture & research record

02 December 2026  |  Consolidated working specification  |  Research and planning

Scope: the discussions preceding the five visual-design questions. This record preserves the intended intelligence, memory, autonomous execution, cloud and media systems. It excludes the subsequent opening-view, labels, menu and chat-panel design decisions.

## 01 / Product vision

Griffin is the flagship personal AI assistant of Praxis Inc., not a collection of selectable personalities. It is intended to grow over years with available technology and resources. Its reusable cognitive foundation may eventually support other assistants, but Griffin comes first.

* One Griffin, one authoritative cognitive core, multiple autonomous Neurons with independent working environments.
* Evidence, reproducible measurements and verifiable sources take precedence over opinions and unverified memories.
* Persistent memory supports reasoning; it is not itself an authority on truth. Contradictory evidence must remain visible rather than being silently reconciled.
* Local-first ownership where practical, with external models and cloud execution available when useful. Hardware constraints should limit concurrency, not permanently limit the architecture.

## Document status

Confirmed direction: native cognitive core; autonomous workers; idle/wake lifecycle; Jellyfin for movies and television; Navidrome for music; CAD $50–100 monthly cloud budget. Engineering proposals remain subject to review. <issue id="b1b2fc22-41b0-4fef-adb7-fb7c502bdcf2" label="PRE-54" href="https://linear.app/precision-aii/issue/PRE-54/research-hindsight-persistent-memory-architecture-feasibility-for" /> is reported open; <issue id="b9db5cac-c8b3-4d44-84a0-3d184276d32b" label="PRE-55" href="https://linear.app/precision-aii/issue/PRE-55/research-autonomous-neurons-isolation-shared-cognitive-core" /> is reported In Review, with no deadline. No installation or implementation was authorized by the research.

Sources: conversation decisions and project-manager summaries; Spencer, Build Your Own Local AI Brain, 26 Nov 2026, seven-page guide supplied in this chat. The full <issue id="b1b2fc22-41b0-4fef-adb7-fb7c502bdcf2" label="PRE-54" href="https://linear.app/precision-aii/issue/PRE-54/research-hindsight-persistent-memory-architecture-feasibility-for" /> and <issue id="b9db5cac-c8b3-4d44-84a0-3d184276d32b" label="PRE-55" href="https://linear.app/precision-aii/issue/PRE-55/research-autonomous-neurons-isolation-shared-cognitive-core" /> reports and Linear status were not independently retrieved.

# 02 / Cognitive core and knowledge

Griffin should own its memory architecture rather than adopt Hindsight as its authoritative store. Short atomic facts and long-form documents may use different storage mechanisms, but they must share one logical authority, stable identifiers and consistent access controls.

* Use permanent node identifiers, durable category and entity relationships, and stored spatial coordinates for assigned knowledge points. Permanent nodes and protected rules are controlled by the user; agents cannot silently rewrite or delete them.
* Retain provenance, timestamps, source references and evidence. Agent reports enter as claims or proposals, not automatically as established facts. Record disagreements and preserve history; user authority over preferences and permissions is distinct from factual truth.
* Support targeted retrieval, semantic and relationship search, and links between conversations, facts and documents. Avoid loading the entire knowledge store into every prompt.
* Use database-level idempotency keys, version checks, non-destructive conflict records and explicit categories. A retry after a timeout must not create duplicate records.
* Capture durable information through controlled events, with rate limits and resource budgets. Do not retain every transcript by default or allow runaway capture loops.
* If the authoritative store is unreachable, report the failure. Do not silently create a second competing memory store. Backups, restore tests and integrity checks are required.

## Learning and model routing

Griffin should learn through retrieval, evidence gathering, user feedback and verification, not pretend that saving a memory updates model weights. Temporary facts may instead carry instructions to recheck a source when needed. Different models or teachers can challenge claims; disagreements remain documented until supported by evidence.

Light Mode handles everyday requests; High Accuracy Mode handles demanding reasoning. Model selection may account for quality, task, latency, resources and cost. The proposed single scheduler prevents multiple large models from competing for VRAM. Local and hosted models remain options.

## Technical neural representation

The previously discussed point-cloud asset reportedly contains 1,192,673 points; the asset was not rechecked here. The intended backend links assigned points to stable records and coordinates, with spatial indexing and meaningful activity events. Pulses should correspond to real operations, not decorative simulated thinking. This is a technical requirement, not a finalized interface design.

# 03 / <issue id="b1b2fc22-41b0-4fef-adb7-fb7c502bdcf2" label="PRE-54" href="https://linear.app/precision-aii/issue/PRE-54/research-hindsight-persistent-memory-architecture-feasibility-for" /> — External memory research

Research direction: study SpencerBrain and Hindsight as engineering references, not as replacements for Griffin. The project manager reported that the expanded audit and guide addendum were posted to <issue id="b1b2fc22-41b0-4fef-adb7-fb7c502bdcf2" label="PRE-54" href="https://linear.app/precision-aii/issue/PRE-54/research-hindsight-persistent-memory-architecture-feasibility-for" />, which remains open.

## Verified in the supplied seven-page guide

* Page 1: an always-on node hosts a memory server and local model; remote agents retrieve facts first and then open relevant vault documents.
* Pages 2–3: the guide recommends 32 GB memory, 16 GB VRAM and 1 TB NVMe for its local setup, wired networking, one large model at a time, and private Tailscale access. These are not Griffin minimum requirements.
* Pages 4–5: Hindsight is pinned and configured on localhost port 8888; dashboard port 9999. WSL2 is a fallback. Scheduled tasks include a ten-minute watchdog and daily 04:00 exports retaining 14 copies.
* Pages 6–7: no automatic session-capture plugins; manual wrap-up retains a short durable fact. A capture loop reportedly consumed a week of subscription allowance in two days. The bank and vault do not automatically synchronize.
* Page 7: timed-out writes may still succeed; recall before retrying. Reflect reportedly takes 1–2 minutes. One two-sentence response took 80 seconds with thinking enabled versus 7.5 seconds disabled. These are reported observations, not universal benchmarks.

## Additional audit findings — manager-reported

The audit describes a custom Vault-Bridge MCP service, private network and token restrictions, protected About-Me files, limited agent write folders, version hashes and per-agent rules. It also describes Hindsight’s Constellation as a flat, shifting layout with decorative pulses and a 200-dot home-view cap. These details are not established by the seven-page guide itself.

## Unresolved documentation issue

Pages 4–5 configure localhost-only listening but later instruct satellites to connect using the node’s Tailscale address. The forwarding mechanism is not specified. Record this as an unresolved documentation gap, not a proven deployment flaw.

Griffin should borrow useful permission, provenance, backup and cross-agent test patterns, while implementing synchronization, conflict protection and memory policy natively. Do not copy decorative activity or unstable spatial layouts.

# 04 / <issue id="b9db5cac-c8b3-4d44-84a0-3d184276d32b" label="PRE-55" href="https://linear.app/precision-aii/issue/PRE-55/research-autonomous-neurons-isolation-shared-cognitive-core" /> — Autonomous Neurons

A Neuron is a persistent worker with a defined role, independent execution environment and access to Griffin through a controlled interface. It is not a separate Griffin or a competing cognitive core. Roles may include research, media, development and project management; the role list is illustrative.

## Proposed execution architecture

* A host Core Broker acts as the policy enforcement point. Short-lived scoped capabilities, authenticated communication and externally enforced permissions restrict access to tools, files and knowledge. No public unrestricted listener.
* Neurons submit provenance-tagged knowledge proposals through the broker with idempotency keys. They may preserve authorized project files, settings and checkpoints, but cannot maintain competing authoritative memory.
* Tier A: hardened rootless containers in a dedicated WSL2 environment for trusted development. Shared kernel means weaker isolation between workers. Tier B: individual VMs or microVMs for stronger separation, particularly browser and permanent workers.
* A persistent core daemon coordinates tasks independently of the desktop window. A per-user logon daemon is proposed for Windows; cloud deployment requires an appropriate service lifecycle. The desktop is a client, not the sole execution process.
* One model scheduler controls inference and large-model residency; Neurons do not each load duplicate weights. Queue work according to available CPU, RAM and VRAM.

## Security and reliability

Workers must not grant themselves permissions, change their isolation boundaries or bypass the broker. Treat external content and retrieved documents as untrusted data, not instructions. Use least privilege, explicit approval for sensitive actions, audit logs, scoped credentials, network restrictions and recovery tests. Test cross-agent boundaries using harmless canaries in authorized environments.

## Reported platform constraints

<issue id="b9db5cac-c8b3-4d44-84a0-3d184276d32b" label="PRE-55" href="https://linear.app/precision-aii/issue/PRE-55/research-autonomous-neurons-isolation-shared-cognitive-core" /> reports that Windows Home lacks Hyper-V and Windows Sandbox but supports WSL2; WSL2 distributions share a kernel and utility VM. It reports LocalSystem service limitations, Linux-only microVM technologies, Windows/WSL socket constraints, and model residency controls in llama.cpp and Ollama. These claims require validation against the full cited report and actual host. Windows edition remains unchecked.

# 05 / Idle, wake and background operation

The user clarified that Neurons should remain idle until awakened. They should not be destroyed and recreated as identities after every task. A registered Neuron remains available even when its execution environment is stopped.

* IDLE — identity, permissions, workspace and task history preserved on disk; execution resources released where possible.
* WAKING — Griffin receives a task or authorized trigger and starts or resumes the assigned environment.
* WORKING — the Neuron executes its task independently, with observable progress and controlled access.
* WAITING / PAUSED — preserve state while awaiting input, resources or approval.
* SAVING — submit results, record provenance, checkpoint authorized files and release resources.
* IDLE — return to availability until awakened again. Failed or offline states must be surfaced separately.

The core and scheduler remain online; individual workers need not remain powered on. A stopped VM still occupies disk space. A running idle VM may retain RAM, so the implementation should distinguish logical idle from suspended or stopped execution. The VPS subscription remains fixed regardless of worker activity.

## Capacity planning — estimates, not benchmarks

| Host | Estimated active workers | Notes |

| --- | --- | --- |

| Current PC: 16 GB RAM, RX 580 8 GB | 1; possibly 2 lightweight | Browser worker alone; hosted/small models |

| 32 GB desktop | 2–4 mixed | Depends on browser and inference load |

| 64–128 GB server, 16–24+ GB VRAM | 5–10+ | Separate environments; larger models |

| Proposed VPS: 24 GB RAM, 8 vCPU | 3–5 lightweight | CPU-only; full VM support unverified |

These are rough planning ranges, not guaranteed capacity. Griffin should allow more registered Neurons than active execution slots. A queue, quotas, checkpoints and resource monitoring determine when workers can wake. The user should be able to pause or shut down background execution explicitly.

# 06 / Griffin Cloud and hosting

The user is willing to spend CAD $50–100 per month. The objective is a private, always-available cloud for Griffin and its workers, without requiring a separate rented server per Neuron. Local, cloud and hybrid execution should remain possible.

## Candidate configuration discussed

* OVHcloud VPS-4: 8 vCores, 24 GB RAM, 200 GB primary storage; optional 200 GB additional storage for $13.90/month. The user reported a $62 checkout price with extras. If tax is excluded, Ontario HST would bring $62 to $70.06.
* Earlier advertised base price of $32.21 and backup options were discussed; current pricing, region, final invoice and renewal terms have not been independently verified for this document.
* CPU-only VPS: suitable for orchestration, databases, lightweight workers and media serving; not a substitute for a dedicated inference GPU. Hosted inference or local models can be used, but local inference requires the personal PC to be available.
* Nested virtualization is not confirmed. Do not promise independent full VMs on this VPS until the provider confirms support. Containers are an alternative with different isolation guarantees.

## Storage decision

For virtual computers alone, the latest recommendation was to start with 200 GB and expand as required. Estimated disk usage: 2–5 GB per lightweight container, 10–20 GB per Linux VM, 15–25 GB with browser, 40–60 GB per Windows VM. These vary with applications and retained work. Shared images and cleanup may reduce usage.

The additional 200 GB costs $166.80 annually. It is optional, not a confirmed purchase or cancellation. If retained, total nominal storage is 400 GB; verify mounting, backup coverage and expansion terms. At 3 GB per movie and a 100 GB infrastructure reserve, 200 GB holds about 33 movies; 400 GB holds about 100. Actual media sizes vary.

## Always-on dependency

For workers to function when the personal PC is off, the cognitive core and required inference must also be reachable. A cloud-hosted core or always-on private server can satisfy this; a local-only core cannot. Use authenticated private connectivity, backups, monitoring and a defined outage policy.

# 07 / Media Neuron and next decisions

## Confirmed media services

Jellyfin is selected for movies and television. Navidrome is selected for music. Both are self-hosted, open-source services with local APIs and no mandatory paid API subscription. Griffin’s Media Neuron coordinates discovery, library search, playback, queues and voice controls; actual integration still needs testing.

* The owner wants to retain only favourite movies, rather than download everything. Streaming does not require storing a permanent copy of every title.
* Jellyfin and Navidrome manage media supplied by the user; they do not automatically provide a commercial content catalogue. Use authorized sources and legally acquired media.
* Consumer mode may locate titles and direct users to legitimate streaming services. Music playback may use existing Spotify, YouTube or Apple Music accounts where permitted, respecting service restrictions and advertisements.
* Owner/developer capabilities and consumer permissions must be separate and enforced in the backend, not solely by prompts. No unrestricted consumer download functionality is planned.

Soulbeet was discussed as a possible supplementary discovery tool, not selected as the primary music infrastructure. No installation or adoption is authorized.

## Review gates before implementation

* Confirm Windows edition and host resources read-only; validate <issue id="b9db5cac-c8b3-4d44-84a0-3d184276d32b" label="PRE-55" href="https://linear.app/precision-aii/issue/PRE-55/research-autonomous-neurons-isolation-shared-cognitive-core" /> technical sources.
* Decide whether shared-kernel Tier A is acceptable for trusted testing; retain stronger isolation as the target.
* Confirm provider pricing, nested virtualization, storage and backup coverage; benchmark browser workers before promising concurrency.
* Specify daemon lifecycle, wake triggers, permissions, quotas, model routing and failure recovery.
* Test memory idempotency, conflict preservation, access boundaries, cross-agent retrieval and backup restoration.
* Validate Jellyfin and Navidrome APIs and authorized playback workflows.

<issue id="b1b2fc22-41b0-4fef-adb7-fb7c502bdcf2" label="PRE-54" href="https://linear.app/precision-aii/issue/PRE-54/research-hindsight-persistent-memory-architecture-feasibility-for" /> and <issue id="b9db5cac-c8b3-4d44-84a0-3d184276d32b" label="PRE-55" href="https://linear.app/precision-aii/issue/PRE-55/research-autonomous-neurons-isolation-shared-cognitive-core" /> remain research records. No changes to Griffin, dependencies, hosting purchases or Linear tasks were made in preparing this master document. This is a consolidation of the agreed scope, not a new implementation approval.

# December 4, 2026 — Architecture decisions and discussion handoff

## Governance and reasoning

The user is the lawmaker and final authority over system rules and permissions. Griffin is the judge: it interprets rules, evaluates evidence and resolves ambiguity within authorized boundaries. Speaker is the advocate and coordinator: it can challenge interpretations, present competing arguments, validate and route findings, but cannot create rules or grant itself permissions. Constructive disagreement is intentional. User authority over rules does not make empirical claims automatically true.

Research is divided into individually identified tasks and evidence items. Browser Neurons gather material; Griffin evaluates what it means. Distinguish source reputation from claim verification, trace original sources where possible, identify shared provenance rather than counting repeated rumors as independent corroboration, and separate recurring supported facts from conflicting assertions. Preserve uncertainty, evidence and provenance; unverifiable claims may be presented as such, not established facts. Griffin has controlled internet access; Browser Neurons perform autonomous browser research.

## Workforce and networking

Hierarchy: Griffin Core → Speaker → Workforce → Autonomous Neurons. Two Browser Neurons remain dedicated browser roles. Browser-only isolated VM environments, temporary output storage, no direct host files, terminal or Vault access; controlled handoff to authorized roles. Session-scoped account access, explicit permission for account actions, sign-out after sessions, maximum account session of 12 hours. Signed-out research remains possible. VPN is proposed for the two Browser Neuron VMs for legitimate network privacy; no separate proxy requirement established. Tailscale is proposed for private infrastructure connectivity, distinct from browser VPN. No networking implementation approved by this document alone.

## Operating modes, effort and permissions

Regular Chat prioritizes personal privacy and restricted personal-data processing. Work Mode is a serious execution environment analogous to coding agents, for projects, learning, research and development. It permits broad adjustable access to relevant context and tools within user-granted permissions; entering it does not override system boundaries or authorize permanent memory creation. Permission levels (Low, Medium, High, and any separately configured grants) independently determine actual actions in either mode. Exact tier boundaries remain pending. Effort settings are separate from operating mode and permissions: Quick, Regular/Auto, Think Harder are the working labels from discussion; verify exact labels and deployment rules against the existing effort-mode specification before implementation. Greater reasoning effort does not grant additional permissions.

## Encryption and privacy

Regular Chat intends end-to-end protection where technically feasible; Work Mode does not require end-to-end encryption because authorized execution environments and services may process readable context. Transport and storage encryption remain the proposed baseline for both. Encrypt internal Griffin–Speaker–Workforce communications, authorized inter-neuron transfers, local/cloud sync, Vault, backups and credentials. Browser connections use HTTPS where supported. The chat header should display an accurate encryption status (e.g. “This conversation is encrypted”) only when the actual protection supports the claim; do not imply end-to-end encryption when external providers or intermediaries can read content. Key management, endpoint trust and precise privacy guarantees remain pending. External SMS and third-party messaging cannot be promised encryption beyond their actual capabilities.

## Explicit memory and cumulative personalization

Permanent memory is explicit: only create or update permanent nodes when the user asks Griffin to remember something. Do not automatically memorialize mistakes, conversations or project activity. Chat history, temporary working context, project artifacts and permanent memory are distinct. Personalization is cumulative authorized knowledge from surveys, permanent nodes, previous problems and solutions, available conversations, projects and relevant Vault material. Chat history is only one contributor. Retrieve personal material when needed and authorized; internet research supplies external context rather than automatically becoming personal memory. Preserve stable node IDs, versions, provenance and verification status. Work Mode's broad execution access does not change the explicit-memory rule.

## Local/cloud continuity and capacity

Hybrid local/cloud operation: local desktop/laptop execution where available, remote cloud continuity when away. Sync conversations, project files, outputs, plugin configurations/connections and GitHub code to the main device; protect credentials separately. Rolling 30-day cloud synchronization/retention window, oldest eligible inactive items first, protect active conversations; verify successful sync before automatic cleanup (proposed safeguard). No duration-based feature cutoff or character limit. Active conversation notifications at 25 minutes, one hour and five hours (final time-based notice); separate capacity/sync warnings. Standard account cloud quota: 10 GB hard cutoff. Developer account: no software-imposed quota, subject to physical capacity. At quota, show storage warning and suspend remote coding, terminal, computer control and remote execution until manual cleanup; remote storage management and local functionality remain available. Prefer self-sufficient free/open-source components where feasible, consolidated paid cloud resources as needed; personal prototype first, commercial scaling later.

## Pending decisions and implementation boundary

* Define exact permission tier boundaries and configurable exceptions.
* Finalize encryption protocols, key ownership, recovery, execution endpoints and truthful UI indicators.
* Discuss cybersecurity and defensive architecture separately as requested.
* Reconcile exact effort-mode terminology and rules with the dedicated specification.
* Validate retention, synchronization and quota edge cases before implementation.

This is a design record, not authorization to install dependencies, change code, deploy infrastructure or begin implementation. Earlier architecture and research are preserved. Where a proposal or technical detail is not finalized, it remains pending rather than silently becoming an approved requirement.