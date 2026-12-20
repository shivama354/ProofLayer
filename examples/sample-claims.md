# ProofLayer Sample Demonstration Claims

Use these **5 test claims** with [`nexus-cloud-security-policy.pdf`](./nexus-cloud-security-policy.pdf) to evaluate ProofLayer across all three verification statuses (**FOUND**, **CONFLICTING**, and **NOT LOCATED**).

---

## How to Run These Claims in ProofLayer

1. Open ProofLayer, create or open a project in **My Projects**, and upload `examples/nexus-cloud-security-policy.pdf`.
2. Switch the input tab to **Verify Text** (or ask the equivalent question in **Ask Document** mode).
3. Paste one claim at a time—or paste all 5 claims together—and click **Verify Claims**.

---

## Test Claims

### Claim 1 — Supporting Evidence (Expected: `FOUND`, Page 1)
> Production service API keys and database credentials must be rotated at least once every 60 calendar days.

### Claim 2 — Supporting Evidence (Expected: `FOUND`, Page 3)
> Suspected data breaches or unauthorized production access must be reported to the Security Operations Center within 4 hours of discovery.

### Claim 3 — Cross-Clause Restriction Contradiction (Expected: `CONFLICTING`, Page 2)
> Section 2.1 gives employees an unrestricted right to work remotely from any country worldwide without prior approval or time limits.

### Claim 4 — Direct Numerical / Duration Contradiction (Expected: `CONFLICTING`, Page 3)
> Immutable production audit logs are deleted after 90 days and retained for less than one year.

### Claim 5 — Unmentioned / Absent Policy Topic (Expected: `NOT LOCATED`, No Page)
> Nexus Cloud Systems reimburses employees up to USD 2,500 annually for external university tuition and PhD degree programs.

---

## Optional Copy-Paste Block (Verify All 5 Together)

```text
Production service API keys and database credentials must be rotated at least once every 60 calendar days.
Suspected data breaches or unauthorized production access must be reported to the Security Operations Center within 4 hours of discovery.
Section 2.1 gives employees an unrestricted right to work remotely from any country worldwide without prior approval or time limits.
Immutable production audit logs are deleted after 90 days and retained for less than one year.
Nexus Cloud Systems reimburses employees up to USD 2,500 annually for external university tuition and PhD degree programs.
```
