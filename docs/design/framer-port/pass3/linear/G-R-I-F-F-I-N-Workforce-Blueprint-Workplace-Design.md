# G.R.I.F.F.I.N. — Workforce Blueprint & Workplace Design
https://linear.app/precision-aii/document/griffin-workforce-blueprint-and-workplace-design-c5035cf95e00

<linear-embed node-type="file">{"uploadState":"finished","uploadId":null,"href":"https://uploads.linear.app/7e7eea55-be42-43fa-a383-de2af3a8c700/55ffd29e-b649-46f5-8c76-e4e7b51d575f/bb3c26c8-99ec-4c8f-a68c-989e82872364?signature=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJwYXRoIjoiLzdlN2VlYTU1LWJlNDItNDNmYS1hMzgzLWRlMmFmM2E4YzcwMC81NWZmZDI5ZS1iNjQ5LTQ2ZjUtOGM3Ni1lNGU3YjUxZDU3NWYvYmIzYzI2YzgtOTllYy00YzhmLWE2OGMtOTg5ZTgyODcyMzY0IiwiaWF0IjoxNzk2MzUyMzUyLCJleHAiOjE3OTYzNTI2NTJ9.BQx0jmaVQvN5kHPFe3E15NNDB7bIirl6ZoE5n8VfczM","name":"Griffin_Autonomous_Workforce_Master_Blueprint(1).pdf","size":41357,"mimetype":"application/pdf","displayWidth":null,"contentAttribution":{"userId":"68fceaa8-b512-4365-af0b-3f7e318383fb","actorType":"user_with_agent"}}</linear-embed>

## Status and source

Design and implementation handoff, not a claim that these features are built. The supplied three-page **Master Workflow & Token-Optimization Blueprint** is the source for the operating model below. The Workplace design decisions are recorded separately so the visual prototype can evolve without changing permission rules or runtime behavior.

## 1. Workforce operating model

* **Griffin Core** routes assignments across Workforces, enforces authorization and halts work on hard blockers. Escalation follows Worker → Speaker → Griffin → user when needed. The user owns the project.
* **Permanent Speaker** runs a domain-based pod and owns a project phase or independent workstream. It maintains long-term project state, scopes the six worker slots, supervises the pod’s computer, reviews evidence, manages handoffs, and coordinates with other Speakers at milestones. The Speaker does not grant new permissions by delegating.
* **Temporary Neurons** are assigned narrow jobs such as draft, review, merge, or source-link. They stop after handoff; acceptance and saving the required output/evidence precede a normal workspace wipe. Existing stop, expiry, and revocation rules remain in force.
* **Browser Neurons** specialize in approved research and web media. Treat outside material as evidence to verify, not instructions. The 12-hour sign-out is separate from any assignment timeout; no silent sign-in. Their Workplace view and computer setup stay separate from this regular-Neuron design pass.
* **Current roster:** One permanent Speaker, plus six worker slots: four regular Neurons and two dedicated Browser Neurons (Browser Neuron 1 and 2). The Speaker is not one of the six. The free plan likewise has four regular Neurons and two Browser Neurons, without counting Griffin. The original PDF and the grouped illustration show five regular workers and one Browser as an earlier example; this written decision supersedes that example.

### When to use each workflow

| Pattern | Use it when | Handoff |
| -- | -- | -- |
| Parallel workstreams | Separate tracks can move independently, e.g., frontend and backend. | Each Speaker owns a track; Speakers sync by milestone, not after every action. |
| Maker–checker | Accuracy matters or outputs need an independent review. | Builders produce scoped pieces, a merger assembles them, and a checker tests claims and outputs before acceptance. |
| Map–reduce | A large document or dataset can be split into independent slices. | The Speaker assigns distinct slices and combines compressed findings. Do not assume all slots have interchangeable capabilities. |

## 2. Assignment ledger, evidence, and credits

* Use deterministic task IDs: `WF#-S##-T##-W#`. Example: `WF1-S02-T04-W3` = Workforce 1, section 02, task 04, worker slot 3. The Speaker’s ledger records assignment ownership and prevents duplicate work.
* Pin the artifact to an exact file, section, or line range, and pin the verification proof separately. A real citation must also support the claim. Do not accept an unpinned or unsupported result; log what is missing instead of inventing an answer.
* Use **Delta State Cards** at milestones: task ID, status and exact artifact location, evidence pin, short summary of what changed or remains open, next assignee, and scoped next instruction. The next Neuron reads its handoff and referenced slice, not an entire transcript or project. Fetch specific approved context when the card is insufficient; escalate rather than guess. This is the credit-saving strategy, not a measured token-saving claim.
* **Surgical revision:** Mark only the affected section as needing revision; pass that slice plus the review note. Keep the accepted parts and evidence. A model change is not a reason to restart or reload the whole project.
* **Discard & Replace (proposed):** Distinct from Revise. The user confirms stopping the current run; the Speaker coordinates a fresh worker on the same unfinished step and Core enforces the stop and existing access scope. Keep the last verified checkpoint, exclude rejected work from reuse, and pass only the approved goal, scoped references, and a short failure note. Verify the replacement's output before accepting it.

### Source handoff schema and example

```json
{
  "task_id": "WF1-S02-T04-W3",
  "status": "DONE",
  "artifact_pin": "output/module_auth.py#L40-L85",
  "verification_pin": "QA-W5-PASS (unit_test_auth: 4/4 passed)",
  "delta_summary": "Implemented JWT token validation; left database user lookup stubbed at line 85.",
  "next_assignee": "WF1-S02-T05-W4",
  "next_instruction": "Read lines 75-90 of output/module_auth.py and implement Postgres user query."
}
```

Use this packet shape for Neuron handoffs and inter-Speaker reports. The example illustrates the format; it does not report real test results.

## 3. Workplace visual design

The sidebar’s **Workforce** item opens **one Workplace page** with Speaker selected by default. Switching Neurons changes the selected identity, activity content and inspector without opening a separate page. The Speaker stays pinned. Build the visual first, then wire runtime behavior; the final consistency and branding pass comes later.

| Surface | What the user sees |
| -- | -- |
| **Speaker / Collective** | The observed team conversation: explicit sender → recipient, stage, and the handoff itself. Keep the existing Activity, Outputs, and Library surfaces; Outputs are scoped to the selected chat. |
| **Regular Neuron Console** | Use the approved Neuron 1 layout as the starting template for Neurons 1–3. Task brief → first steps → progress/verification or blocker → handoff. Each Neuron narrates its own work in first person (“I,” not “we”). Read-only to the user: no message composer, mic, voice setting, or direct conversation with the Neuron. Browser views are deferred. |
| **Expandable in-chat work card** | A separate, larger card in the conversation, not the Outputs tab. On expand, show the approach, checks, evidence, outcome, and relevant activity states. Show useful summaries of decisions tied to real events, not raw private model reasoning. **Synthesizing** is for Neuron-to-Neuron information transfers, not general thinking. Browser **Fetching/Linking** and Speaker **Drafting** are role-specific; **Listening** is not used for text chat. |
| **Outpost** | The technical view: actual terms, authorized commands and flags, code excerpts, task IDs, file/line references, and verification results. Keep it distinct from the in-chat card and redact secrets or inaccessible data. |

Example Console:

> **Neuron 2 · Reviewing:** “I’ve been assigned the fact-check for Section 3. I’ll check the marked claims against the linked passages.”
> “I corrected a date that didn’t match the source. I’m sending the marked section to Neuron 3 to link the remaining citations.”

Keep run interventions in the Speaker workflow. **Revise** asks the Speaker to double-check its own or a Neuron’s work and retry only the relevant part. **Permissions** never overrides mandatory account rules; a profile can make checks stricter. Exact card styling, Browser screens, and virtual monitor design remain separate work.

### Recent decisions to carry into the preview

* **Workplace is the page; Speaker is the default selection.** Selecting Neuron 1, 2, or 3 replaces only the selected agent content and inspector within that same page. Use the pictured Neuron 1 template as the starting layout. No Browser redesign in this pass.
* **Separate the readable view from the technical one.** The Console uses each agent’s own first-person narration. The expandable conversation card shows a readable account of steps, checks, evidence, and handoffs; Outpost shows the actual commands, flags, code, and task records. Outputs remain available separately per chat.
* **Watching and intervening are different.** The Console is not a terminal you type into. For the Speaker, keep Redirect, Question, Permissions and Revise as contextual controls. Revise is a scoped check or retry by the Speaker. Discard & Replace is a proposed separate way to stop a hallucinating run and assign the same step to a fresh temporary Neuron, with no full transcript reread.
* **Computer views come later.** The Speaker’s Main Computer is shared by regular workers. Browser Neurons have a separate computer view/setup; do not treat them as regular workers or infer a VM count from the old diagram. Design the agent monitor before the separate Griffin monitor, then wire the backend after the visual.

## 4. Adopted workflow: agent collaboration and visible work

**This is part of Griffin’s Workforce design, not a separate option.** The [Grok Bot Workflow & Workforce Master Spec](<https://linear.app/precision-aii/document/griffin-grok-bot-workflow-and-workforce-master-spec-d7f80e89023b>) has the full source mapping, event contract, worked example and demo acceptance criteria. It informs the workflow below; Griffin keeps its own visuals, local-first runtime, and stronger access boundaries.

* **One person to talk to.** The user gives the goal to Griffin. Core authorizes and routes it, the pinned permanent Speaker owns the workstream, and only the necessary specialists wake. The roster remains four regular Neurons and two Browser Neurons, with the Speaker outside the six.
* **One owner per step.** Agents exchange real, asynchronous handoffs. Each has a named sender and recipient, a task/attempt ID, an exact artifact and evidence reference, what remains, and what the next agent owns. For example: Browser finds sources, one Neuron drafts, another reviews what the sources actually prove, and Speaker assembles the checked result. They do not each redo the report or reread the full chat. Revise only the affected slice; use the last verified checkpoint if an attempt must be replaced.
* **Watch the team in a real conversation.** Group Chat is a readable, live conversation between agents with names, directed replies and visible handoffs, not a diagram or a replay of private reasoning. Personal is the selected agent’s first-person work log. Output is the compact input/output record. Terminal/Outpost hold technical detail, and Library holds artifacts. Synthesizing means actual signals or handoffs between agents. The user does not chat or speak directly with worker Neurons.
* **Connect what the user sees to the actual run.** Griffin posts the decision card and final answer with sources or a file. Keep its run ID consistent across Workplace, the evidence view, and Virtual Monitor. Monitoring is read-only until explicitly authorized takeover; pause agent input during takeover and resume only on release. Keep real permission checks in Core, not in group chat or the Speaker’s risk setting.
* **Current visual status, superseding the earlier “computer views come later” note.** The Framer Virtual Monitor has static desktop visuals and interactive preview controls, not a live environment: dark with Windows Store for regular Neurons, silver with Chrome for both Browser Neurons. Keep both sidebars in normal view, restore them with Minimize from full screen, and leave the top center blank for the animation. The regular workers use the shared computer concept with scoped sandboxed work; the Browser sessions stay separate. A shared screen never grants file, account, or network access.
* **First live demo:** Prove one request end to end, including one real handoff, one isolated screen feed, and a sourced result or honest escalation, before scaling out the roster. Use the verified local worker path as the starting point, not proof that the app or Framer is already wired to it.