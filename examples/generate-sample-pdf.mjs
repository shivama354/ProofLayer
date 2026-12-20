import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function wrapParagraph(text, maxChars = 82) {
  const lines = [];
  for (const rawLine of text.split('\n')) {
    if (!rawLine.trim()) {
      lines.push('');
      continue;
    }
    const words = rawLine.trim().split(/\s+/);
    let current = '';
    for (const word of words) {
      if (current && current.length + 1 + word.length > maxChars) {
        lines.push(current);
        current = word;
      } else {
        current = current ? `${current} ${word}` : word;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

const PAGES = [
  {
    header: 'NEXUS CLOUD SYSTEMS — ENTERPRISE GOVERNANCE POLICY (NCS-POL-2026-04)',
    title: 'Section 1. Access Control and Credential Security',
    blocks: [
      'Effective Date: January 15, 2026 | Version: 2.4 | Owner: Office of the CISO',
      'Section 1.1 Multi-Factor Authentication.\n(1) All full-time employees, contractors, and third-party vendors must enable hardware-backed FIDO2 multi-factor authentication (MFA) before accessing any production environment or internal code repository.',
      'Section 1.2 Credential and API Key Rotation.\n(1) Production service API keys and database credentials must be rotated at least once every 60 calendar days and stored exclusively in the enterprise secret manager. Hardcoding credentials in source code repositories or client applications is strictly forbidden.',
      'Section 1.3 Privileged Session Recording.\n(1) Interactive administrative sessions on production Kubernetes clusters are logged continuously and reviewed weekly by the Security Engineering team.',
    ],
  },
  {
    header: 'NEXUS CLOUD SYSTEMS — ENTERPRISE GOVERNANCE POLICY (NCS-POL-2026-04)',
    title: 'Section 2. Hybrid and Remote Work Policy',
    blocks: [
      'Section 2.1 Domestic Hybrid Work Eligibility.\n(1) Eligible engineering, product, and operations staff may work remotely from approved domestic locations within their country of primary employment for up to three (3) days per week upon completion of their 90-day onboarding period.',
      '(2) Provided that nothing in Section 2.1 permits unrestricted global remote work: employees are strictly prohibited from accessing corporate systems or working remotely from outside their country of primary employment without prior written authorization from both Legal Compliance and the Chief Information Security Officer (CISO), and any approved international work arrangement shall not exceed 14 consecutive calendar days per calendar year.',
      'Section 2.3 Endpoint Security on Remote Devices.\n(1) Remote work may only be performed on company-managed laptops running full-disk encryption and active endpoint detection agents.',
    ],
  },
  {
    header: 'NEXUS CLOUD SYSTEMS — ENTERPRISE GOVERNANCE POLICY (NCS-POL-2026-04)',
    title: 'Section 3. Incident Response, Data Retention and Refunds',
    blocks: [
      'Section 3.1 Security Incident Escalation.\n(1) Any suspected data breach or unauthorized production access must be reported to the Security Operations Center (SOC) within 4 hours of discovery via the dedicated incident hotline.',
      'Section 3.2 Audit Log Retention.\n(1) Immutable production audit logs and access telemetry shall be retained in encrypted cold storage for a minimum period of 7 years to satisfy regulatory and forensic audit obligations.',
      'Section 3.3 Enterprise Subscription Refund Policy.\n(1) Annual enterprise subscription customers may request a full refund within 30 calendar days of initial contract execution, provided that total platform API usage has not exceeded 10,000 requests during that period.',
    ],
  },
  {
    header: 'NEXUS CLOUD SYSTEMS — ENTERPRISE GOVERNANCE POLICY (NCS-POL-2026-04)',
    title: 'Section 4. Workplace Sustainability and Regional Facilities',
    blocks: [
      'Section 4.1 Green Data Center Initiative.\n(1) Nexus Cloud Systems targets 85% renewable energy sourcing across all regional colocation facilities by Q4 2027.',
      'Section 4.2 Commuter Transit Subsidy.\n(1) Employees commuting to the Pune or Bengaluru offices are eligible for a monthly public transit reimbursement of up to INR 4,500 upon submission of valid metro or bus passes.',
      'Section 4.3 Visitor Escort Policy.\n(1) All external visitors entering secure engineering floors must wear a visible temporary badge and remain accompanied by an authorized host employee at all times.',
    ],
  },
];

async function generate() {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle('Nexus Cloud Systems Enterprise Security & Governance Policy v2.4');
  pdfDoc.setAuthor('ProofLayer Demonstration Dataset');
  pdfDoc.setCreationDate(new Date('2026-01-15T00:00:00.000Z'));
  pdfDoc.setModificationDate(new Date('2026-01-15T00:00:00.000Z'));

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  for (let i = 0; i < PAGES.length; i++) {
    const spec = PAGES[i];
    const page = pdfDoc.addPage([612, 792]);

    // Header
    page.drawText(spec.header, {
      x: 50,
      y: 745,
      size: 8.5,
      font: fontBold,
      color: rgb(0.25, 0.32, 0.45),
    });

    // Section Title
    page.drawText(spec.title, {
      x: 50,
      y: 712,
      size: 14,
      font: fontBold,
      color: rgb(0.06, 0.12, 0.23),
    });

    let y = 680;
    for (const block of spec.blocks) {
      const wrapped = wrapParagraph(block, 80);
      for (let lineIdx = 0; lineIdx < wrapped.length; lineIdx++) {
        const line = wrapped[lineIdx];
        const isHeadingLine = /^Section \d+\.\d+/.test(line);
        page.drawText(line, {
          x: 50,
          y,
          size: 10.5,
          font: isHeadingLine ? fontBold : fontRegular,
          color: rgb(0.1, 0.14, 0.2),
        });
        y -= 16;
      }
      y -= 14;
    }

    // Footer page number
    page.drawText(`Page ${i + 1} of ${PAGES.length}`, {
      x: 50,
      y: 42,
      size: 9,
      font: fontRegular,
      color: rgb(0.4, 0.45, 0.52),
    });
  }

  const outPath = path.join(__dirname, 'nexus-cloud-security-policy.pdf');
  const pdfBytes = await pdfDoc.save();
  fs.writeFileSync(outPath, Buffer.from(pdfBytes));
  console.log(`Generated ${outPath} (${pdfBytes.length} bytes, ${PAGES.length} pages)`);
}

generate();
