# Expected Verification Results — Sample Policy Dataset

Document under test: [`nexus-cloud-security-policy.pdf`](./nexus-cloud-security-policy.pdf) (4 pages, 508 words)  
Test inputs: [`sample-claims.md`](./sample-claims.md)  
Validated end-to-end against `pdfExtractor.ts` + `retriever.ts` + live Google Gemini (`gemini-4-hydrogen`) via `geminiVerifier.ts`.

---

## Summary Table

| # | Claim | Expected Status | PDF Page | Policy Section |
|---|---|---|---|---|
| 1 | Production service API keys and database credentials must be rotated at least once every 60 calendar days. | **FOUND** | **Page 1** | Section 1.2(1) |
| 2 | Suspected data breaches or unauthorized production access must be reported to the Security Operations Center within 4 hours of discovery. | **FOUND** | **Page 3** | Section 3.1(1) |
| 3 | Section 2.1 gives employees an unrestricted right to work remotely from any country worldwide without prior approval or time limits. | **CONFLICTING** | **Page 2** | Section 2.1(1) & 2.1(2) |
| 4 | Immutable production audit logs are deleted after 90 days and retained for less than one year. | **CONFLICTING** | **Page 3** | Section 3.2(1) |
| 5 | Nexus Cloud Systems reimburses employees up to USD 2,500 annually for external university tuition and PhD degree programs. | **NOT LOCATED** | `null` *(No page)* | Absent from document |

---

## Detailed Validated Outputs

### Claim 1 — `FOUND` (Page 1)
- **Claim:** `Production service API keys and database credentials must be rotated at least once every 60 calendar days.`
- **Verification Status:** `FOUND`
- **Verified PDF Page:** `Page 1`
- **Verbatim Evidence Quotation:**
  > `"Production service API keys and database credentials must be rotated at least once every 60 calendar days"`
- **Reasoning Summary:** Section 1.2(1) on Page 1 explicitly requires rotating production service API keys and database credentials at least once every 60 calendar days, with no contradicting exceptions elsewhere in the policy.

---

### Claim 2 — `FOUND` (Page 3)
- **Claim:** `Suspected data breaches or unauthorized production access must be reported to the Security Operations Center within 4 hours of discovery.`
- **Verification Status:** `FOUND`
- **Verified PDF Page:** `Page 3`
- **Verbatim Evidence Quotation:**
  > `"Any suspected data breach or unauthorized production access must be reported to the Security Operations Center (SOC) within 4 hours of discovery via the dedicated incident hotline."`
- **Reasoning Summary:** Section 3.1(1) on Page 3 directly substantiates the 4-hour Security Operations Center escalation requirement.

---

### Claim 3 — `CONFLICTING` (Page 2)
- **Claim:** `Section 2.1 gives employees an unrestricted right to work remotely from any country worldwide without prior approval or time limits.`
- **Verification Status:** `CONFLICTING`
- **Verified PDF Page:** `Page 2`
- **Verbatim Evidence Quotation:**
  > `"(2) Provided that nothing in Section 2.1 permits unrestricted global remote work: employees are strictly prohibited from accessing corporate systems or working remotely from outside their country of primary employment without prior written authorization from both Legal Compliance and the Chief Information Security Officer (CISO), and any approved international work arrangement shall not exceed 14 consecutive calendar days per calendar year."`
- **Reasoning Summary:** Section 2.1(1) only permits domestic remote work up to 3 days per week after onboarding, and the proviso in Section 2.1(2) on Page 2 explicitly prohibits working outside the country of primary employment without prior written approval from Legal Compliance and the CISO and caps approved international work at 14 consecutive calendar days per year.

---

### Claim 4 — `CONFLICTING` (Page 3)
- **Claim:** `Immutable production audit logs are deleted after 90 days and retained for less than one year.`
- **Verification Status:** `CONFLICTING`
- **Verified PDF Page:** `Page 3`
- **Verbatim Evidence Quotation:**
  > `"Immutable production audit logs and access telemetry shall be retained in encrypted cold storage for a minimum period of 7 years to satisfy regulatory and forensic audit obligations."`
- **Reasoning Summary:** Section 3.2(1) on Page 3 mandates a minimum retention period of 7 years in encrypted cold storage, directly contradicting the claim that logs are deleted after 90 days and kept for under one year.

---

### Claim 5 — `NOT LOCATED` (No Page Located)
- **Claim:** `Nexus Cloud Systems reimburses employees up to USD 2,500 annually for external university tuition and PhD degree programs.`
- **Verification Status:** `NOT LOCATED`
- **Verified PDF Page:** `null` *(displayed as `No page located`)*
- **Verbatim Evidence Quotation:** `null`
- **Reasoning Summary:** While Page 4 mentions an INR 4,500 monthly commuter transit reimbursement, no section of the 4-page policy mentions university tuition reimbursement or PhD degree programs. Missing evidence is classified as `NOT LOCATED` rather than `CONFLICTING`.
