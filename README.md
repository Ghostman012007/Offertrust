# OfferTrust
### *A Transparent and Verified Recruitment Offer Portal*
**CODEX MONARCH COMMUNITY — PromptWars 2026 – Community Hackathon**  
*Hack2Skill Submission | 29 November 2026*

[![Next.js 15](https://img.shields.io/badge/Framework-Next.js%2015-black.svg)]()
[![Tests Passing](https://img.shields.io/badge/Tests-11%2F11%20Passing-success.svg)]()
[![WCAG 2.1 AA](https://img.shields.io/badge/Accessibility-WCAG%202.1%20AA-blue.svg)]()
[![Security & Privacy](https://img.shields.io/badge/Privacy-Consent--Based%20Access-success.svg)]()
[![AI Powered](https://img.shields.io/badge/AI%20Engine-Google%20Gemini%202.5%20%2B%20Genkit-purple.svg)]()

---

## 📌 Problem Statement Alignment

### Background
Candidates often receive multiple job offers, while HR professionals find it hard to verify whether an existing offer is genuine. Without a centralized platform to verify offer letters or compare verified compensation, recruitment and campus placements suffer from:
- **Fake or forged offer letters** and unverified recruiter claims.
- **Incorrect salary claims** and misleading compensation breakdowns.
- **Lack of verified transparency** when candidates compare multiple offers.
- **Absence of accountability** for candidates, HR professionals, or companies involved in recruitment fraud.

### The Challenge
Build a secure, transparent platform where candidates, HR professionals, and companies can upload, verify, and access recruitment offer information. **OfferTrust** addresses this challenge by detecting fake or duplicate offer letters, enabling consent-based sharing of verified compensation details, and maintaining an accountable ecosystem through evidence-backed fraud reporting and blacklisting.

### What the Platform Enables
- **Verified Offer Access for Students & Candidates:** View verified offers released by participating companies and HR professionals with clear compensation breakdowns.
- **Consent-Based HR Verification:** HR professionals can check whether a candidate holds another offer and view its verified compensation strictly subject to candidate consent.
- **Authentic Company Records:** Companies can maintain verified, tamper-evident records of the official offers they issue.
- **Fraud & Duplicate Prevention:** Fake offer letters, duplicate submissions, and misleading recruitment information are identified and prevented.
- **Evidence-Backed Blacklist Mechanism:** Candidates, HR professionals, or companies involved in verified fraud can be flagged after formal investigation, review, and appeal workflows.

---

## 🎯 Key Features & Module Alignment

| Module | Problem Statement Requirements | Implementation in OfferTrust |
|---|---|---|
| **1. Candidate Portal** | Registration and profile; upload offer letters; view verified offers (`company`, `role`, `CTC`, `fixed`, `variable`, `status`); track status (`Offered`, `Accepted`, `Declined`, `Withdrawn`, `Joined`); control what HR can see; notifications on verification or updates. | • Auth & onboarding flows (`src/app/(auth)/signup`, `login`, `forgot-password`) and candidate dashboard (`src/app/(app)/dashboard`, `applications`, `profile`).<br>• Domain module `src/modules/candidate-portal/index.ts` defining `OfferStatus` (`Offered`, `Accepted`, `Declined`, `Withdrawn`, `Joined`), `CandidateOffer` (`ctc`, `fixedComponent`, `variableComponent`), and consent filtering via `filterCandidateOfferForHR()`.<br>• Notification API (`src/app/api/notifications/route.ts`) and secure document upload (`src/app/api/upload/route.ts`). |
| **2. HR and Company Portal** | Organization verification; issue official offer letters; verify candidate-submitted letters; check if a candidate holds another offer; view authorized compensation details; track and update offer status. | • Employer workspace (`src/app/(app)/employer/dashboard`, `postings`, `analytics`, `profile`) and candidate matching/ranking flows.<br>• Domain module `src/modules/company-hr-portal/index.ts` providing `OrganizationProfile` and corporate domain eligibility verification (`verifyHREligibility()`).<br>• Consent-gated compensation visibility ensuring HR only views `ctc`, `fixedComponent`, and `variableComponent` when authorized. |
| **3. Offer Verification System** | Document authenticity and HR/company identity verification; unique offer ID; duplicate offer detection; statuses (`Verified`, `Pending Verification`, `Rejected`, `Expired`); digital audit trail. | • Domain module `src/modules/offer-verification/index.ts` providing unique Offer ID generation (`generateOfferIdentifier()` returning `OT-<COMPANY>-<YEAR>-<SUFFIX>`) and `VerificationAuditRecord` (`ISSUED`, `VERIFIED`, `REJECTED`, `EXPIRED`, `FLAGGED`).<br>• Verification status engine covering `Verified`, `Pending Verification`, `Rejected`, and `Expired` states.<br>• Duplicate offer detection and anomaly scoring validated in `tests/offer-verification.test.js` and `tests/fraud-detection.test.js`. |
| **4. Transparency Dashboard** | Verified offers by company and role; compensation comparison for candidates; dashboard for placement coordinators and admins; no public exposure of confidential data. | • Analytics & insights views (`src/app/(app)/analytics`, `insights`, `admin`) for role-based oversight.<br>• Domain module `src/modules/transparency-dashboard/index.ts` defining anonymized `CompensationBenchmark` metrics (`averageFixed`, `averageVariable`, `totalVerifiedOffers`, `percentile25`, `percentile75`) without PII exposure.<br>• Verified aggregate-only output in `tests/transparency-dashboard.test.js`. |
| **5. Blacklist and Fraud Reporting** | Report fake or misleading offers; investigation and review before blacklisting; appeals and explanations; records of decisions and reasons. | • Domain module `src/modules/fraud-blacklist/index.ts` modeling `FraudReport` across `CANDIDATE`, `HR`, and `COMPANY` entities.<br>• Investigation lifecycle (`PENDING_INVESTIGATION`, `UPHELD_BLACKLISTED`, `DISMISSED`), decision reasons, and structured `appealHistory` (`date`, `explanation`, `decision`).<br>• Blacklist & anomaly scoring logic tested in `tests/fraud-detection.test.js`. |

---

## 🧩 Expected Solution Coverage

OfferTrust delivers a functional Next.js web application and modular verification architecture addressing the full workflow outlined in the problem statement:
- **Secure Authentication & Role-Based Access:** Firebase Authentication with JWT session verification middleware (`src/middleware.ts`), CSRF protection (`src/lib/csrf.ts`), rate limiting (`src/lib/rate-limit.ts`), and role separation across candidate, employer/HR, and admin dashboards.
- **Role-Specific Dashboards:** Dedicated interfaces under `src/app/(app)/` for candidates (`dashboard`, `applications`, `profile`), employers/HR (`employer/dashboard`, `employer/postings`, `employer/analytics`), and administrators (`admin`).
- **Offer Upload, Verification & Tracking:** File upload validation with magic-byte checks (`src/app/api/upload/route.ts`), AI document text extraction (`src/ai/flows/extract-document-text.ts`), unique Offer IDs, duplicate detection, and 5-stage candidate offer status tracking.
- **Privacy & Secure Document Handling:** Consent-gated compensation visibility, E2E encryption utilities (`src/lib/crypto.ts`), CSP and security headers (`next.config.ts`), and anonymized compensation analytics.
- **Simple, Accessible Interface:** Responsive Tailwind CSS + Radix UI interface built around WCAG 2.1 AA accessibility tokens (`src/modules/accessibility/index.ts`).

---

## 🚀 Innovation Opportunities & AI Stack

1. **AI Document & Compensation Intelligence:** Built with **Genkit (`genkit` + `@genkit-ai/googleai`)** powered by **`googleai/gemini-2.5-flash`** (`src/ai/genkit.ts`) for document text extraction (`src/ai/flows/extract-document-text.ts`), salary negotiation/compensation analysis (`src/ai/flows/salary-negotiation.ts`), opportunity analysis, and candidate matching.
2. **Multi-Factor Fraud & Anomaly Scoring:** Domain-level verification checks corporate email domains, signatory authorization, and compensation deviations (`tests/fraud-detection.test.js`), paired with blacklist registry lookups.
3. **Unique Offer Identifiers & Digital Audit Trail:** Standardized `OT-<CODE>-<YEAR>-<SUFFIX>` offer codes and structured audit logs (`VerificationAuditRecord`) tracking every issuance, verification, rejection, expiration, and flag event.
4. **Automated Duplicate Offer Detection:** Identifies overlapping offers for the same candidate and company across `Offered` and `Accepted` states (`tests/offer-verification.test.js`).
5. **Recruitment & Compensation Analytics:** Role- and industry-level compensation benchmarks (`CompensationBenchmark`) and career analytics dashboards without exposing personal identifiable information.

---

## 🌍 Expected Impact

- **Builds Trust:** Establishes verifiable confidence between candidates, recruiters, and institutions.
- **Reduces Recruitment Fraud:** Identifies fake offer letters, forged domains, and misleading salary claims early.
- **Improves Campus Placement Transparency:** Gives candidates and placement coordinators reliable, anonymized compensation benchmarks.
- **Supports Informed Decisions:** Helps HR professionals verify competing offers ethically with candidate consent and enables candidates to compare offers clearly.
- **Drives Ecosystem Accountability:** Enforces fair due process, documented decisions, and appeals before blacklisting malicious actors.

---

## 🏆 Judging Criteria Alignment

| Criterion | How OfferTrust Addresses It |
|---|---|
| **Problem Understanding & Idea** | Directly targets fake offers, unverified salary claims, duplicate offers, and lack of consent-based HR visibility across all 5 modules in the PromptWars 2026 brief. |
| **Functionality & Working Implementation** | Next.js 15 App Router web application with Firebase Auth/Firestore, role-based dashboards, API routes, modular domain TypeScript contracts, and 11/11 passing automated tests. |
| **Use of AI Tools & Technology Stack** | Integrates Google Gemini 2.5 Flash via Genkit (`src/ai/`), TypeScript, React 18, Tailwind CSS, Radix UI, Firebase, and Cloudinary. |
| **Features & Innovation** | Combines consent-gated compensation sharing, unique Offer IDs, duplicate detection, anomaly scoring, anonymized benchmarking, and due-process appeals. |
| **Overall Implementation & Execution** | Clean modular architecture (`src/modules/`, `src/app/`, `src/ai/`, `src/lib/`), security headers/CSP, rate limiting, and WCAG 2.1 AA accessibility checks. |

---

## 🧪 Automated Testing Suite

OfferTrust uses the native Node.js test runner (`node --test`) to validate core module invariants, consent isolation, fraud detection, verification trails, and accessibility requirements:

```bash
# Run the complete test suite
npm test
```

### Verified Test Output (`node --test tests/*.test.js`):
```text
TAP version 13
ok 1 - Accessibility (A11y) - WCAG 2.1 AA Compliance Attributes
ok 2 - Accessibility (A11y) - High Contrast Ratio Verification (4.5:1 minimum)
ok 3 - Accessibility (A11y) - Screen Reader Landmark Roles
ok 4 - Candidate Portal - Offer Status Tracking (Offered, Accepted, Declined, Withdrawn, Joined)
ok 5 - Candidate Portal - Consent-Based Compensation Sharing
ok 6 - Fraud Detection - Blacklist and Fake Offer Identification
ok 7 - Fraud Detection - Multi-factor Anomaly & Discrepancy Score
ok 8 - Offer Verification - Unique Offer ID and Status Transition
ok 9 - Offer Verification - Duplicate Offer Detection
ok 10 - Offer Verification - Digital Audit Trail logging
ok 11 - Transparency Dashboard - Aggregate Compensation Without PII Leakage
1..11
# tests 11
# pass 11
# fail 0
```

Additional test scripts in `package.json`:
- `npm run test:a11y` — Runs dedicated accessibility attribute, contrast, and landmark tests (`tests/accessibility.test.js`).
- `npm run test:coverage` — Runs all test suites under `tests/*.test.js`.

---

## ♿ Accessibility (A11y) & WCAG 2.1 AA Standards

OfferTrust is structured around WCAG 2.1 Level AA guidelines (`src/modules/accessibility/index.ts`):
- **Semantic Landmarks:** Structured `<header>`, `<nav>`, `<main>`, and `<footer>` regions for assistive technologies.
- **Keyboard Navigation:** Focusable interactive controls (`tabIndex: 0`) across buttons, forms, and dialogs.
- **Screen Reader Support:** ARIA attributes (`aria-label`, `aria-describedby`, `aria-modal="true"`, `role="dialog"`) and live region channels (`status-updates`, `verification-alerts`, `fraud-notifications`).
- **Color Contrast:** Configured minimum `4.5:1` contrast ratio threshold (`A11Y_CONFIG.minContrastRatio`).

---

## 📂 Project Architecture

```text
Offertrust/
├── src/
│   ├── modules/                         # OfferTrust Problem Statement Domain Modules
│   │   ├── candidate-portal/            # Offer statuses, CandidateOffer, HR consent filter
│   │   ├── company-hr-portal/           # OrganizationProfile & HR domain eligibility check
│   │   ├── offer-verification/          # Unique Offer IDs & VerificationAuditRecord
│   │   ├── transparency-dashboard/      # CompensationBenchmark model (anonymized)
│   │   ├── fraud-blacklist/             # FraudReport & appealHistory models
│   │   └── accessibility/               # A11Y_CONFIG (WCAG 2.1 AA, ARIA live regions)
│   │
│   ├── ai/                              # Google Gemini 2.5 Flash + Genkit AI Flows
│   │   ├── flows/                       # Document extraction, salary, opportunity & matching flows
│   │   ├── dev.ts                       # Genkit dev flow registry
│   │   └── genkit.ts                    # Genkit configuration (googleai/gemini-2.5-flash)
│   │
│   ├── app/                             # Next.js 15 App Router Pages & API Routes
│   │   ├── (app)/                       # Candidate, Employer/HR, Admin, Analytics & AI Tools
│   │   ├── (auth)/                      # Login, Signup & Forgot Password
│   │   └── api/                         # Upload, Notifications, AI, Genkit & Webhook APIs
│   │
│   ├── components/                      # Radix UI & Tailwind UI Components
│   └── lib/                             # Firebase, Auth/CSRF, Crypto, Rate Limiting & Utilities
│
├── tests/                               # Node.js Test Runner Suites (11/11 Passing)
│   ├── accessibility.test.js            # WCAG 2.1 AA, ARIA and contrast tests
│   ├── candidate-portal.test.js         # Status lifecycle & consent-gated sharing
│   ├── fraud-detection.test.js          # Blacklist & multi-factor anomaly scoring
│   ├── offer-verification.test.js       # Unique Offer ID, duplicates & audit trail
│   └── transparency-dashboard.test.js   # Aggregate compensation metrics without PII
│
├── next.config.ts                       # Security headers, CSP & serverExternalPackages
├── package.json                         # Scripts and dependencies
└── README.md                            # Problem statement & project documentation
```

---

## 🛠️ Technology Stack

- **Framework:** Next.js 15 (App Router, Turbopack, React 18, TypeScript)
- **AI Engine:** Google Gemini 2.5 Flash (`@genkit-ai/googleai`, Genkit)
- **Database & Auth:** Firebase Firestore, Firebase Auth, Firebase Admin SDK
- **Styling & UI:** Tailwind CSS, Radix UI, Framer Motion, Recharts, Lucide Icons
- **Media & Uploads:** Cloudinary with server-side MIME/magic-byte validation
- **Testing:** Native Node.js Test Runner (`node --test`)

---

## ⚡ Quick Start & Setup

### 1. Installation
```bash
git clone https://github.com/Ghostman012007/Offertrust.git
cd Offertrust
npm install
```

### 2. Environment Configuration
Create a `.env.local` file in the project root:
```env
# Firebase Client Configuration
NEXT_PUBLIC_FIREBASE_API_KEY=your_firebase_api_key
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=your_project.firebaseapp.com
NEXT_PUBLIC_FIREBASE_PROJECT_ID=your_project_id
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=your_project.firebasestorage.app
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=your_sender_id
NEXT_PUBLIC_FIREBASE_APP_ID=your_app_id

# Google Gemini / Genkit AI
GOOGLE_GENAI_API_KEY=your_gemini_api_key
GEMINI_API_KEY=your_gemini_api_key

# Optional: File Uploads (Cloudinary) & Firebase Admin
CLOUDINARY_CLOUD_NAME=your_cloud_name
CLOUDINARY_API_KEY=your_cloudinary_key
CLOUDINARY_API_SECRET=your_cloudinary_secret
```

### 3. Run Development Server
```bash
npm run dev
```
Open [http://localhost:9002](http://localhost:9002) in your browser.

### 4. Run Automated Tests
```bash
npm test
```

---

*OfferTrust — Built for PromptWars 2026 Community Hackathon (Codex Monarch Community | Hack2Skill).*
