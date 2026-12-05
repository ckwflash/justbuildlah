# 01: A real image produces an auditable classification

**What to build:** A developer can feed one real image to the live Gemini Decision 1 classifier through a minimal CLI or developer view and see an inspectable result: the source image reference, every category answer, the quality answer, provider usage and the routing decision. This is the product's feasibility gate — before any owner-facing UI exists, it proves the event account reaches `gemini-decision-1`, that the SDK contract holds, and that clear damage, clean surfaces, confusing negatives and blurred footage produce distinguishable, auditable outputs. Note: real calls need the Gemini Developer API credential, and event Cloud credits are claimable on-site only from 10:35 am (goo.gle/justbuildlah-credits, INFORMATION.md) — confirm Developer API inference is covered by the claimed credits rather than assuming Cloud credits pay for it; until then, build against the recorded-response adapter and record the account/billing path as the explicit blocker it is.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] Clear damage, a clean image, a grout/shadow confusing-negative and blurred footage each produce inspectable classification results that are visibly distinguishable (HDB-CHECKER-TECH-PLAN.md:114)
- [ ] A confident negative is handled correctly, and missing or blocked answers stay unassessed rather than becoming negatives
- [ ] Routing uses the category's positive probability, not the generic winner-confidence field; raw answers, question version and routing decision are preserved for audit (HDB-CHECKER-TECH-PLAN.md:70-71)
- [ ] Model access, the pinned SDK version supporting `decisions.create`, and the billing/credit path are recorded (credits claimable from 10:35 am; Developer API coverage confirmed, not assumed)
- [ ] The same interface runs against a deterministic recorded-response adapter, so integration tests need no live calls

**Verify:** the four live feasibility images produce inspectable CLI output with distinct, correct-looking routes, and the recorded-response adapter test passes with no network access
