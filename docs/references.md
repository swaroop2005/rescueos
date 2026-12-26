# Design references

The [pilot pack](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797841775583-dellivery_pack_v1.1.zip), the kickoff transcript and the [sandbox contract](https://em6eedf3kv.ap-south-1.awsapprunner.com/) are the primary sources for this implementation. The pack is supplied separately by the organiser. It is excluded from Git, the web assets and model training.

The [interface guide](design.md) connects the design references to specific controls, keyboard behaviour and phone layouts.

## Product decisions

[Delhivery SmartNDR](https://help.delhivery.com/docs/smartndr) already describes outreach through several channels, automated recommendations and scoring. A useful pilot question is how an operator could explain or challenge a specific booking in under a minute. RescueOS puts the customer's correction, approved version, submitted action and read-back together. It uses this contest's synthetic **Dellivery** API. It has no access to Delhivery production systems. The sandbox's explicit return confirmation differs from real identity verification and cancellation procedures.

| Reference | Decision in RescueOS |
|---|---|
| [Chatwoot](https://github.com/chatwoot/chatwoot) | Keep the queue, conversation and shipment evidence together. An operator can claim the thread and pause automated replies. |
| [Rasa CALM](https://rasa.com/docs/learn/concepts/calm/) | Split language interpretation from process rules. A proposed intent has no authority to write. |
| [Langfuse experiment comparison](https://langfuse.com/docs/evaluation/experiments/compare-experiments) | Keep provider diagnostics, scenario runs, version, failed cases and response times separate. Record redacted event names instead of storing full transcripts in the lab. |
| [MCP Streamable HTTP](https://developers.cloudflare.com/agents/model-context-protocol/protocol/transport/) and [private service bindings](https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/) | Two private tools separate understanding the message from writing a checked reply. Neither receives courier credentials. |

## Research with implementations

These are design influences. RescueOS uses its own state machine and tests. No accuracy or reliability result from a paper transfers to this pilot.

| Work | Idea applied | Where to inspect |
|---|---|---|
| [Task-oriented dialogue with in-context learning](https://arxiv.org/abs/2402.12234) · [code](https://github.com/RasaHQ/tod-in-context-learning) · [CALM](https://rasa.com/docs/learn/concepts/calm/) | Ask for a small, typed interpretation first. Keep business checks and side effects in application code. | [Schema](../shared/interpret.ts) and [planner](../server/agent/planner.ts) |
| [Task-Oriented Dialogue as Dataflow Synthesis](https://arxiv.org/abs/2009.11423) · [code](https://github.com/microsoft/task_oriented_dialogue_as_dataflow_synthesis/blob/master/README-SEMANTICS.md) | Keep enough prior state to resolve a reference or revise a choice. “The second one” refers to the choices actually offered. | [Context](../server/agent/dialogue.ts) and [reference checks](../server/agent/interpretation.ts) |
| [Faithful and Controllable Dialogue Response Generation](https://arxiv.org/abs/2209.07800) · [code](https://github.com/microsoft/dataflow2text) | Keep factual decisions separate from wording. Generate the conversational sentence after validation, check its vocabulary and markers, then substitute verified facts. | [Writer](../server/agent/writer.ts) and [reply checks](../shared/reply-guard.ts) |
| [CheckList](https://aclanthology.org/2020.acl-main.442/) · [code](https://github.com/marcotcr/checklist) | Compare how a question, a change of mind and a negation affect the same proposal. Check the action even when the text sounds plausible. | [Paired probes](../evaluation/dialogue.ts) and [conversation tests](../tests/dialogue.test.ts) |
| [CoCo](https://github.com/salesforce/coco-dst) | Modify goals and slot values while keeping earlier turns unchanged. Exercise reversals as well as paraphrases. | [Variations](../tests/variations.test.ts) |
| [CheckDST](https://github.com/wise-east/CheckDST) | Test specific capabilities and failure families. A single aggregate score can hide a broken negation or a stale goal. | [Quality cases](../tests/quality.test.ts) |
| [τ-bench](https://github.com/sierra-research/tau-bench) | Assess the resulting system state and repeat the interaction. A fluent reply can still leave the wrong booking. | [Live smoke checks](../scripts/live-smoke.ts) |
| [ToolSandbox](https://github.com/apple-aiml-research/ToolSandbox) | Check intermediate milestones as well as the end state, including an unserviceable PIN, missing consent and the absence of premature writes. | [Replay harness](../evaluation/run.ts) and [database tests](../tests/flow.integration.ts) |
| [Beldi](https://github.com/eniac/Beldi) | A serverless process may vanish between a remote side effect and a local commit. Put recovery identity in durable storage. | [Operation leasing and reconciliation](../server/db/actions.ts) |

The [RIFL paper](https://web.stanford.edu/~ouster/cgi-bin/papers/rifl.pdf) and [transactional outbox guidance](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html) inform the operation ID, approval transaction and retry path. This implementation relies on the TMS honouring its idempotency contract. It cannot guarantee that a third party never sends another instruction.

## Implementation and licensing

Dependencies and exact versions are recorded in [package-lock.json](../package-lock.json). The production build exports [client dependency notices](https://rescueos.swaroopchandraponnada999.workers.dev/third-party-licenses.md) and [font licences](https://rescueos.swaroopchandraponnada999.workers.dev/font-licenses.txt). Fonts are served locally. The paper repositories above are reading references, separate from the runtime dependencies.
