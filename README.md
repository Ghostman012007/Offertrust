<p align="center">
  <img src="https://img.shields.io/badge/Next.js-16.4-black?logo=next.js" alt="Next.js 16" />
  <img src="https://img.shields.io/badge/TypeScript-6.0-3178C6?logo=typescript&logoColor=white" alt="TypeScript 6" />
  <img src="https://img.shields.io/badge/Firebase-13.4-FFCA28?logo=firebase&logoColor=black" alt="Firebase" />
  <img src="https://img.shields.io/badge/Gemini_AI-Integrated-4285F4?logo=google&logoColor=white" alt="Gemini AI" />
  <img src="https://img.shields.io/badge/Tests-79_Passing-brightgreen?logo=vitest" alt="79 Tests Passing" />
  <img src="https://img.shields.io/badge/Coverage-82%25%2B_Core_Logic-brightgreen" alt="Coverage" />
  <img src="https://img.shields.io/badge/WCAG_2.1_AA-Compliant-blue" alt="WCAG 2.1 AA" />
  <img src="https://img.shields.io/badge/CI%2FCD-GitHub_Actions-2088FF?logo=githubactions&logoColor=white" alt="CI/CD" />
</p>

# OfferTrust — Secure Recruitment Offer Verification & Fraud Detection Platform

> **A production-grade platform that cryptographically verifies recruitment offer letters, detects document tampering through multi-layer forensics, enforces candidate-controlled field-level consent before any HR review, and guarantees due-process blacklist governance with separation-of-duties and appeal rights.**

---

## Table of Contents

1. [Problem Statement & Motivation](#1-problem-statement--motivation)
2. [Solution Architecture](#2-solution-architecture)
3. [Key Features](#3-key-features)
4. [Technology Stack](#4-technology-stack)
5. [System Architecture](#5-system-architecture)
6. [User Roles & Access Control](#6-user-roles--access-control)
7. [Offer Verification Pipeline](#7-offer-verification-pipeline)
8. [Candidate Consent & Privacy Model](#8-candidate-consent--privacy-model)
9. [Fraud Reporting, Evidence Bundles & Appeals](#9-fraud-reporting-evidence-bundles--appeals)
10. [Security Architecture](#10-security-architecture)
11. [Performance & Optimization](#11-performance--optimization)
12. [Code Quality](#12-code-quality)
13. [Testing Strategy & Coverage](#13-testing-strategy--coverage)
14. [Accessibility (WCAG 2.1 AA)](#14-accessibility-wcag-21-aa)
15. [Project Structure](#15-project-structure)
16. [Getting Started](#16-getting-started)
17. [Environment Variables](#17-environment-variables)
18. [Available Scripts](#18-available-scripts)
19. [CI/CD Pipeline](#19-cicd-pipeline)
20. [Deployment](#20-deployment)
21. [3-Minute Demo Script](#21-3-minute-demo-script)

---

## 1. Problem Statement & Motivation

Recruitment fraud is a **bilateral threat** affecting both sides of the hiring process:

| Victim         | Threat Vector                                                        | Real-World Impact                                                 |
| -------------- | -------------------------------------------------------------------- | ----------------------------------------------------------------- |
| **Candidates** | Fake offer scams, impersonated company domains, advance-fee fraud    | Financial loss, identity theft, wasted time                       |
| **Employers**  | Forged offer letters used in salary negotiation, inflated CTC claims | Overpaying candidates, broken compensation equity, legal exposure |

### Why Existing Solutions Fail

- **Manual HR verification** requires candidates to share full compensation details without consent controls — a privacy violation.
- **AI-only fraud detectors** produce opaque scores without deterministic proof, leading to false positives and no due process.
- **Background check services** focus on identity and criminal records, not document-level forensic verification.

### OfferTrust's Differentiators

| Principle                            | Implementation                                                                                                                                                           |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Deterministic over Probabilistic** | SHA-256 hashing, arithmetic CTC verification, and company ground-truth matching produce provable, auditable results — not opaque AI scores.                              |
| **Consent-First Privacy**            | HR reviewers see zero compensation data until the candidate explicitly grants field-level access. Revocation is instant and fail-closed.                                 |
| **Due-Process Governance**           | Blacklisting requires cryptographically locked evidence bundles, qualifying deterministic proof, separation-of-duties enforcement, and built-in candidate appeal rights. |
| **Multi-Layer Forensics**            | Combines structural PDF analysis, Cloud Vision OCR, Gemini AI extraction, and verified employer ground truth into a single pipeline.                                     |

### Problem Statement Alignment Matrix

| Requirement Area                  | Implementation Highlights                                                                                                            | Key Files                                                                        |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| **Candidate Portal**              | Verified registration/profile, private PDF vault, SHA-256 & CTC breakdown, PDF download, field-level consent, notifications, appeals | `src/app/(dashboard)/offers/`, `consent/`, `appeals/`, `dashboard/`              |
| **HR & Company Portal**           | Corporate domain DNS TXT verification, Platform Admin approval, HR invites, consent-gated review, ground-truth offer API             | `src/components/companies/`, `consent/HrConsentPanel.tsx`, `api/company-offers/` |
| **Offer Verification System**     | PDF magic-byte & structural forensics, OCR fallback, Gemini extraction, duplicate shingling, deterministic CTC & ground-truth match  | `src/lib/forensics/`, `src/lib/verification/`, `src/lib/offers/`                 |
| **Zero Confidential Leaks**       | Client Firestore & Storage deny-all rules, HttpOnly session cookies, fail-closed consent projection, immutable access audit logs     | `firestore.rules`, `storage.rules`, `src/lib/consent/service.ts`                 |
| **Fraud & Blacklist Due Process** | `.eml` SPF/DKIM/DMARC forensics, verified company attestations, SHA-256 locked Evidence Bundles, separation of duties, appeals       | `src/lib/evidence/`, `src/components/evidence/`, `src/components/admin/`         |

---

## 2. Solution Architecture

```mermaid
flowchart TB
    subgraph Client["Browser (Next.js 16 App Router)"]
        UI[React 19 UI + Tailwind CSS 4]
    end

    subgraph Server["Next.js API Route Handlers (Server-Side Only)"]
        AUTH[Firebase Admin Auth + RBAC + CSRF]
        PIPE[Offer Verification Pipeline]
        CONSENT[Consent Engine]
        EVIDENCE[Evidence & Blacklist Engine]
    end

    subgraph External["Google Cloud Services"]
        FA[Firebase Auth]
        FS[(Cloud Firestore)]
        GCS[(Firebase Storage)]
        OCR[Cloud Vision OCR]
        GEM[Gemini 2.5 Flash AI]
        DNS[DNS TXT Resolver]
    end

    UI -->|HttpOnly Cookie + CSRF Origin| AUTH
    AUTH --> PIPE
    AUTH --> CONSENT
    AUTH --> EVIDENCE
    PIPE --> OCR
    PIPE --> GEM
    PIPE --> FS
    PIPE --> GCS
    CONSENT --> FS
    EVIDENCE --> FS
    AUTH --> FA
    AUTH --> DNS
```

---

## 3. Key Features

### Document Verification

- **SHA-256 Integrity Hashing** — Every uploaded PDF is fingerprinted; exact duplicates detected instantly.
- **Structural PDF Forensics** — `pdf-lib` inspects producer/creator metadata, font diversity, baseline offsets, and suspicious whiteout/overlay rectangles.
- **Bounded OCR Fallback** — Google Cloud Vision processes up to 5 pages (15s timeout) when embedded text extraction is insufficient.
- **Prompt-Injection-Hardened AI Extraction** — Gemini 2.5 Flash extracts compensation fields with untrusted text wrapped in `<UNTRUSTED_DOCUMENT_TEXT>` delimiters.
- **Deterministic CTC Verification** — Independent arithmetic checks (`fixedTotal + variableCompensation + annualizedEquity` vs `statedTotalCtc`, where `fixedTotal` uses `base + hra + allowances + employerPf` or `statedFixedCtc`), words-vs-numbers consistency, multi-year equity inflation detection, statutory INR PF ratio checks, and verified company ground-truth matching.
- **Near-Duplicate Detection** — Text shingling identifies semantically similar documents across submissions.

### Privacy & Consent

- **Zero Default Exposure** — HR users cannot read any offer data before an active consent grant exists.
- **Granular Field-Level Control** — Candidates approve/deny individual scopes: `authenticityStatus`, `verifiedCtc`, `fixedVariableBreakdown`, `role`, `issuer`.
- **Fail-Closed Enforcement** — Revoked or expired grants immediately return `403 FORBIDDEN`. If audit log write fails, access is denied (never leaks unaudited data).
- **Full Transparency** — Candidates inspect every HR access event via audit history.

### Fraud & Accountability

- **`.eml` Email Forensic Parsing** — Inspects SPF/DKIM/DMARC results, From/Return-Path/Reply-To alignment, and domain similarity.
- **Cryptographically Locked Evidence Bundles** — Canonical SHA-256 manifest hash; any post-lock tampering triggers `409 EVIDENCE_HASH_MISMATCH`.
- **Separation-of-Duties Blacklisting** — The fraud report filer cannot approve the blacklist decision. Requires qualifying deterministic or company-attested proof.
- **Built-in Appeal Rights** — Only the blacklisted candidate can appeal; Platform Admins resolve as `UPHELD` or `OVERTURNED`.

### Enterprise Features

- **DNS TXT Domain Verification** — Companies prove domain ownership before anchoring ground-truth offers.
- **Platform Admin Governance** — Review/approve company applications, provision company admins, manage user account status via Admin APIs (self-suspension blocked), and adjudicate evidence bundles, blacklists, and appeals.
- **HR Invite System** — Company Admins invite HR members; membership revocation triggers refresh token revocation.

---

## 4. Technology Stack

| Layer              | Technology                              | Purpose                                                        |
| ------------------ | --------------------------------------- | -------------------------------------------------------------- |
| **Framework**      | Next.js 16.4 (App Router)               | Server-side API routes + React 19 SSR/SSG                      |
| **Language**       | TypeScript 6.0 (strict mode)            | End-to-end type safety                                         |
| **Styling**        | Tailwind CSS 4.3                        | Utility-first responsive design                                |
| **Icons**          | Lucide React                            | Consistent, accessible SVG icons                               |
| **Authentication** | Firebase Auth + Firebase Admin SDK      | Client sign-up/sign-in + server-side token verification        |
| **Database**       | Cloud Firestore                         | Real-time document database with security rules                |
| **Storage**        | Firebase Storage                        | Private PDF storage (all client access denied via rules)       |
| **AI Extraction**  | Gemini 2.5 Flash (`@google/genai`)      | Structured compensation field extraction with prompt hardening |
| **OCR**            | Google Cloud Vision                     | Bounded PDF text extraction fallback (max 5 pages)             |
| **PDF Forensics**  | `pdf-lib` + `pdfjs-dist`                | Structural metadata, font, overlay, and baseline analysis      |
| **Validation**     | Zod 4.6 (`.strict()`)                   | Runtime schema validation on all API inputs                    |
| **Testing**        | Vitest 5.1 + Testing Library + axe-core | Unit, integration, E2E, security, and accessibility testing    |
| **Coverage**       | `@vitest/coverage-v8`                   | V8-based code coverage reporting                               |
| **Linting**        | ESLint 10 + Prettier 3.10               | Consistent code style and quality enforcement                  |
| **CI/CD**          | GitHub Actions                          | Automated format → lint → typecheck → test → build pipeline    |

---

## 5. System Architecture

### Core Modules

```
src/lib/
├── auth/                    # Authentication, CSRF, RBAC, session management
│   ├── csrf.ts              # Origin-based CSRF validation (assertTrustedOrigin)
│   ├── rbac.ts              # Permission map, company membership, resource ownership
│   ├── service.ts           # Registration, role management, privileged field injection detection
│   └── session.ts           # Cookie/Bearer token verification, session issuance
├── companies/
│   └── service.ts           # Company onboarding, DNS TXT verification, HR invites, admin provisioning
├── consent/
│   └── service.ts           # Field-level consent projection, fail-closed verification, audit logging
├── evidence/
│   ├── bundle.ts            # Evidence Bundle canonicalization, SHA-256 locking, qualification evaluation
│   ├── eml-parser.ts        # .eml header parsing, SPF/DKIM/DMARC extraction, domain spoof detection
│   └── service.ts           # Fraud reports, blacklist governance, separation-of-duties, appeals
├── forensics/
│   ├── duplicates.ts        # SHA-256 exact match + text shingling near-duplicate detection
│   ├── pdf-analyzer.ts      # pdf-lib structural forensics (metadata, fonts, overlays, baselines)
│   └── validation.ts        # PDF magic bytes, file size, SHA-256 hashing
├── offers/
│   └── service.ts           # Upload pipeline, Gemini extraction, CTC verification, ground-truth matching
├── verification/
│   └── ctc-verifier.ts      # Deterministic CTC arithmetic, words-vs-numbers, verdict computation
├── adapters/
│   ├── firebase-admin.ts    # Server-side Firestore/Auth/Storage gateway abstraction
│   ├── firebase-client.ts   # Client-side Firebase Auth wrapper with rollback support
│   ├── gemini.ts            # Prompt-injection-hardened Gemini extraction with TTL caching
│   ├── vision-ocr.ts        # Bounded Cloud Vision OCR with timeout
│   └── dns.ts               # DNS TXT record resolver with 5s timeout
├── env.ts                   # Environment validation, placeholder detection, public config projection
├── errors.ts                # Typed error hierarchy with sanitized response serialization
└── rate-limit.ts            # Sliding-window in-memory rate limiter with bounded bucket eviction
```

### API Routes (35 Route Files / 45 HTTP Handlers)

All 35 API route files follow consistent defense-in-depth patterns: CSRF origin validation → sliding-window rate limiting → Firebase Admin token verification → RBAC permission check → Zod `.strict()` schema validation → business logic → sanitized error response.

| Domain                        | Endpoints                                                                                                                                                                                                                                      | Methods                 |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| **Auth & Health**             | `/api/health`, `/api/auth/client-config`, `/api/auth/register`, `/api/auth/session`, `/api/auth/logout`, `/api/auth/me`, `/api/users/[uid]`                                                                                                    | `GET`, `POST`, `PATCH`  |
| **Companies & Invites**       | `/api/companies`, `/api/companies/[id]/verify-domain`, `/api/companies/[id]/invites`, `/api/companies/[id]/members`, `/api/companies/[id]/members/[uid]`, `/api/companies/[id]/anchor-eligibility`, `/api/invites/accept`, `/api/hr/workspace` | `GET`, `POST`, `DELETE` |
| **Offers & Ground Truth**     | `/api/offers`, `/api/offers/[id]`, `/api/offers/[id]/download`, `/api/company-offers`                                                                                                                                                          | `GET`, `POST`           |
| **Consent & Audit**           | `/api/consent/requests`, `/api/consent/requests/[id]/respond`, `/api/consent/requests/[id]/revoke`, `/api/consent/access-history`, `/api/hr/offers/[offerId]/consented`                                                                        | `GET`, `POST`           |
| **Fraud, Evidence & Appeals** | `/api/fraud-reports`, `/api/evidence-bundles`, `/api/evidence-bundles/[id]/lock`, `/api/blacklist`, `/api/appeals`, `/api/appeals/[id]/resolve`, `/api/notifications`                                                                          | `GET`, `POST`           |
| **Platform Admin**            | `/api/admin/companies/[id]/review`, `/api/admin/companies/[id]/admins`, `/api/admin/users`, `/api/admin/users/[uid]/status`                                                                                                                    | `GET`, `POST`           |

---

## 6. User Roles & Access Control

| Role             | Self-Assignable | Capabilities                                                                                                                                                                                                |
| ---------------- | :-------------: | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CANDIDATE`      |       ✅        | Upload offer PDFs, view forensic verdicts, download own PDFs, grant/deny/revoke HR consent, inspect audit history, submit fraud reports, submit appeals                                                     |
| `HR`             |       ✅        | Accept company invites, request field-level consent, view consented offer projections (audit-logged), submit fraud reports                                                                                  |
| `COMPANY_ADMIN`  |       ❌        | Apply for company verification, trigger DNS TXT verification, invite/revoke HR members, register ground-truth offers via `POST /api/company-offers`                                                         |
| `PLATFORM_ADMIN` |       ❌        | Review company applications, provision admins, manage user status via `/api/admin/users/[uid]/status` (self-suspension blocked), assemble/lock evidence bundles, issue blacklist decisions, resolve appeals |

> **Security Invariant:** `PLATFORM_ADMIN` and `COMPANY_ADMIN` are never self-assignable. Protected field injection attempts (`companyId`, `status`, `emailVerified`, `membershipStatus`) are detected, logged to the security audit trail, and rejected with `403 ROLE_SELF_ASSIGNMENT_FORBIDDEN`.

---

## 7. Offer Verification Pipeline

```mermaid
flowchart LR
    A["PDF Upload"] --> B["SHA-256 Hash + Magic Bytes"]
    B --> C["Duplicate/Near-Dup Check"]
    C --> D["pdf-lib Structural Forensics"]
    D --> E["Text Extraction + Bounded OCR"]
    E --> F["Gemini AI Field Extraction"]
    F --> G["7-Day TTL Cache Check"]
    G --> H["Deterministic CTC Verification"]
    H --> I["Company Ground-Truth Match"]
    I --> J["Verdict Computation"]
```

### Pipeline Stages

| Stage                      | Technology                            | Key Behavior                                                                                                     |
| -------------------------- | ------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| **1. Upload & Validation** | `node:crypto`, custom validators      | PDF magic bytes, max file size, SHA-256 digest, rate limiting                                                    |
| **2. Duplicate Detection** | Custom shingling algorithm            | Exact SHA-256 match + Jaccard-similarity near-duplicate detection                                                |
| **3. PDF Forensics**       | `pdf-lib`                             | Producer/creator metadata flags, font diversity analysis, baseline offset detection, whiteout rectangle scanning |
| **4. Text Extraction**     | `pdfjs-dist` + Cloud Vision           | Embedded text extraction with bounded OCR fallback (max 5 pages, 15s timeout)                                    |
| **5. AI Extraction**       | Gemini 2.5 Flash                      | Structured field extraction with `<UNTRUSTED_DOCUMENT_TEXT>` prompt-injection mitigation                         |
| **6. Caching**             | Firestore TTL cache (`analysisCache`) | 7-day cache keyed by `SHA256(sha256:normalizedTextHash)_v1.0.0` — avoids redundant LLM calls                     |
| **7. CTC Verification**    | Custom arithmetic engine              | Component sum check, words-vs-numbers consistency, company ground-truth field-by-field comparison                |
| **8. Verdict**             | Deterministic rules engine            | `VERIFIED`, `SUSPICIOUS`, `MISMATCH`, or `UNVERIFIABLE` based on deterministic math, ground truth, and forensics |

---

## 8. Candidate Consent & Privacy Model

```mermaid
stateDiagram-v2
    [*] --> PENDING: HR requests access
    PENDING --> APPROVED: Candidate approves all fields
    PENDING --> PARTIAL: Candidate approves selected fields
    PENDING --> DENIED: Candidate denies
    APPROVED --> REVOKED: Candidate revokes
    PARTIAL --> REVOKED: Candidate revokes
    REVOKED --> [*]: Access immediately blocked (fail-closed)
```

### Design Principles

| Principle                        | Implementation                                                                                              |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| **Zero Default Exposure**        | No offer data is readable by HR until an active consent grant exists                                        |
| **Granular Scopes**              | 5 independent field scopes: `authenticityStatus`, `verifiedCtc`, `fixedVariableBreakdown`, `role`, `issuer` |
| **Fail-Closed on Revocation**    | `REVOKED` or expired (`expiresAt <= now`) → immediate `403 FORBIDDEN`                                       |
| **Fail-Closed on Audit Failure** | If `ConsentAccessLog` write fails, access is denied (data never leaked unaudited)                           |
| **Full Transparency**            | `/api/consent/access-history` returns every HR access event for the candidate                               |

---

## 9. Fraud Reporting, Evidence Bundles & Appeals

### Evidence Bundle Lifecycle

```mermaid
flowchart LR
    FR["Fraud Report Filed"] --> EB["Evidence Bundle Assembled"]
    EB --> LOCK["Bundle Locked (SHA-256 Manifest)"]
    LOCK --> QUALIFY["Qualification Check"]
    QUALIFY --> BL["Blacklist Decision (Second Admin)"]
    BL --> APPEAL["Candidate Appeal"]
    APPEAL --> RESOLVE["Resolution: UPHELD or OVERTURNED"]
```

### Blacklist Governance Invariants

| Invariant                               | Enforcement                                                                                                |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Cannot blacklist on AI suspicion alone  | Requires `QUALIFIED` bundle with deterministic or company-attested proof                                   |
| Bundle must be cryptographically locked | `verifyLockedEvidenceBundle()` checks `locked`, `lockedAt`, `lockedByUid`, and recomputes `manifestSha256` |
| Post-lock tampering detection           | SHA-256 recomputation → `409 EVIDENCE_HASH_MISMATCH` on mismatch                                           |
| Separation of duties                    | Fraud report filer ≠ blacklist decision maker → `403 FORBIDDEN` with audit log                             |
| Appeal ownership                        | Only the blacklisted candidate can submit an appeal → `assertResourceOwner()` check                        |

---

## 10. Security Architecture

### Defense-in-Depth Layers

| Layer                                    | Mechanism                                                                                                                                                                                                                        | Evidence                       |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| **Authentication**                       | Firebase Admin `verifyIdToken` / `verifySessionCookie` on every protected route                                                                                                                                                  | `src/lib/auth/session.ts`      |
| **Session Security**                     | `HttpOnly`, `SameSite=Lax`, `Secure` (production), `Path=/`                                                                                                                                                                      | `src/lib/auth/service.ts`      |
| **CSRF Protection**                      | `assertTrustedOrigin()` validates `Origin`/`Referer` against `ALLOWED_ORIGINS` on all mutations                                                                                                                                  | `src/lib/auth/csrf.ts`         |
| **RBAC**                                 | Server-side permission map with 24 granular permissions, never client-evaluated                                                                                                                                                  | `src/lib/auth/rbac.ts`         |
| **Rate Limiting**                        | Sliding-window limiter (`AUTH_RATE_LIMITS`) across 7 policy buckets (`register`, `session`, `logout`, `me`, `consent-request`, `fraud-report`, `appeal`) protecting auth, offer upload, consent, fraud report, and appeal routes | `src/lib/rate-limit.ts`        |
| **Input Validation**                     | Zod `.strict()` schemas on all API inputs + `parseJsonBody` wrappers                                                                                                                                                             | Every service file             |
| **Error Sanitization**                   | `toErrorResponse()` never leaks stack traces, internal paths, or sensitive data                                                                                                                                                  | `src/lib/errors.ts`            |
| **Storage Rules**                        | `allow read, write: if false` — all PDF access is server-mediated                                                                                                                                                                | `storage.rules`                |
| **Security Headers**                     | CSP, X-Frame-Options: DENY, X-Content-Type-Options: nosniff, Referrer-Policy, Permissions-Policy, HSTS (prod)                                                                                                                    | `next.config.ts`               |
| **Token Revocation**                     | `revokeRefreshTokens()` on user suspension and HR membership revocation                                                                                                                                                          | `src/lib/companies/service.ts` |
| **Privileged Field Injection Detection** | Server-side detection of `companyId`, `status`, `emailVerified` injection attempts in registration payloads                                                                                                                      | `src/lib/auth/service.ts`      |
| **Prompt Injection Mitigation**          | Untrusted document text wrapped in `<UNTRUSTED_DOCUMENT_TEXT>` delimiters before Gemini processing                                                                                                                               | `src/lib/adapters/gemini.ts`   |

### Security Test Suite (14 Negative Invariant Tests)

Every security invariant is verified by dedicated negative tests in `tests/security/phase7-negative.test.ts`:

- CANDIDATE cannot perform HR consent requests → `403`
- Unauthenticated requests rejected → `401`
- Suspended users blocked → `403 ACCOUNT_SUSPENDED`
- Platform Admin self-suspension blocked → `409 CONFLICT`
- HR cannot list ground-truth offers → `403`
- Unlocked bundle cannot trigger blacklist → `409`
- Same reporter cannot approve their own blacklist → `403` (separation of duties)
- Wrong candidate cannot submit another's appeal → `403`
- HR with no company membership blocked → `403`
- Malformed JSON returns sanitized error (no stack trace leaks) → `400`
- Rate limiting enforced on consent, fraud report, and appeal endpoints
- CSP, X-Frame-Options, X-Content-Type-Options headers configured

---

## 11. Performance & Optimization

| Optimization                 | Implementation                                                                                                           | Benefit                                                               |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| **Gemini TTL Cache**         | Firestore-backed 7-day cache (`analysisCache`) keyed by `SHA256(sha256:normalizedTextHash)_v1.0.0`                       | Eliminates redundant LLM calls on re-uploads or identical templates   |
| **Bounded PDF & OCR**        | `MAX_OFFER_PDF_BYTES = 10 MB`, `MAX_OFFER_PDF_PAGES = 15`, `MAX_OCR_PDF_PAGES = 5` (15s timeout), `MAX_EML_BYTES = 2 MB` | Prevents unbounded memory, parsing, and OCR costs on oversized inputs |
| **Request Timeouts**         | Gemini: 15s, Vision OCR: 15s, DNS TXT: 5s                                                                                | Prevents external service hangs from blocking user requests           |
| **Pagination**               | `limit`/`offset` on offer listings                                                                                       | Prevents unbounded query results                                      |
| **Rate Limiter Eviction**    | `MAX_BUCKETS = 10,000` with LRU eviction                                                                                 | Bounded memory usage on sliding-window rate limiter                   |
| **Static Page Generation**   | 14 pages pre-rendered at build time (SSG)                                                                                | Sub-100ms initial page loads                                          |
| **Server External Packages** | `firebase-admin`, `pdf-lib`, `pdfjs-dist`, `@google/genai`, `@google-cloud/vision` externalized                          | Faster webpack builds, smaller client bundles                         |

---

## 12. Code Quality

### Standards

| Metric                     | Status                                                                                                                                       |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| **TypeScript Strict Mode** | ✅ Zero `tsc --noEmit` errors                                                                                                                |
| **ESLint**                 | ✅ Zero errors (eslint-config-next + prettier)                                                                                               |
| **Prettier**               | ✅ All 130 files formatted consistently                                                                                                      |
| **Zod Strict Schemas**     | ✅ `.strict()` on all API input schemas (rejects unknown keys)                                                                               |
| **Dependency Injection**   | ✅ All service handlers accept `deps` parameter for testability                                                                              |
| **Gateway Abstraction**    | ✅ Firebase Admin wrapped in typed `ServerGateways` interface                                                                                |
| **Error Hierarchy**        | ✅ Typed `AppError` subclasses: `ValidationError`, `UnauthorizedError`, `ForbiddenError`, `ConflictError`, `NotFoundError`, `RateLimitError` |
| **No `any` Types**         | ✅ Strict TypeScript with explicit typing throughout                                                                                         |

### Codebase Statistics

| Metric                          | Count                                             |
| ------------------------------- | ------------------------------------------------- |
| Source files (`src/`)           | 93                                                |
| Test files (`tests/`)           | 22 (20 test suites + setup & gateway helpers)     |
| Total TypeScript lines          | 19,055 (`12,929` in `src/` + `6,126` in `tests/`) |
| API route files / HTTP handlers | 35 route files (45 HTTP method exports)           |
| UI pages                        | 14                                                |
| React components                | 15                                                |

---

## 13. Testing Strategy & Coverage

### Test Suite Summary

| Category              | Files  | Tests  | Description                                                                                                                       |
| --------------------- | :----: | :----: | --------------------------------------------------------------------------------------------------------------------------------- |
| **Unit Tests**        |   5    |   27   | PDF forensics, CTC verification, `.eml` parsing, env validation, Google adapter mocks, client registration rollback               |
| **Integration Tests** |   5    |   22   | Auth API flows, RBAC & company lifecycle, offer upload pipeline, consent fail-closed enforcement, evidence & blacklist governance |
| **End-to-End**        |   1    |   1    | Full Phases 1–5 journey across all 35+ route handlers in a single test                                                            |
| **Security**          |   2    |   17   | 14 negative invariant tests + Firestore storage rules verification                                                                |
| **Accessibility**     |   7    |   12   | `axe-core` WCAG 2.1 AA audits across all pages, forms, and dashboard panels                                                       |
| **Total**             | **20** | **79** | **All passing ✅**                                                                                                                |

### Code Coverage (V8)

Scoped to core server logic and API handlers (`src/lib/**/*.ts` and `src/app/api/**/*.ts`, per `vitest.config.mts`).

| Module                             | Statements |  Lines   | Functions |
| ---------------------------------- | :--------: | :------: | :-------: |
| `lib/offers/service.ts`            |   92.64%   |  92.59%  |   100%    |
| `lib/forensics/`                   |   90.75%   |  90.74%  |  95.45%   |
| `lib/verification/ctc-verifier.ts` |   89.13%   |  89.70%  |  87.50%   |
| `lib/evidence/`                    |   87.94%   |  88.08%  |  93.10%   |
| `lib/auth/`                        |   85.48%   |  85.77%  |  82.60%   |
| `lib/consent/service.ts`           |   83.73%   |  84.24%  |  84.61%   |
| `lib/companies/service.ts`         |   83.33%   |  83.85%  |  92.00%   |
| `lib/adapters/gemini.ts`           |   94.87%   |  94.87%  |  87.50%   |
| `lib/auth/csrf.ts`                 |    100%    |   100%   |   100%    |
| All API route handlers             |  **100%**  | **100%** | **100%**  |

---

## 14. Accessibility (WCAG 2.1 AA)

### Compliance Evidence

| Requirement             | Implementation                                                                                                    |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------- |
| **Semantic HTML**       | All pages use `<section>`, `<article>`, `<nav>`, `<main>`, `<form>`, `<h1>`–`<h3>` with correct heading hierarchy |
| **ARIA Labels**         | `aria-labelledby`, `aria-label`, `aria-hidden="true"` on decorative icons, `role="status"` on loading indicators  |
| **Form Accessibility**  | All inputs have associated `<label>` elements, error messages linked via `aria-describedby`                       |
| **Color Contrast**      | Tailwind CSS color palette verified for ≥4.5:1 contrast ratio (normal text) and ≥3:1 (large text)                 |
| **Keyboard Navigation** | All interactive elements are focusable and operable via keyboard                                                  |
| **Alert Components**    | `AlertBanner` component with `role="alert"` for error/success/warning states                                      |
| **Automated Testing**   | 7 `axe-core` test suites (12 tests) covering every page, form, and dashboard panel — **zero violations**          |

### Automated Accessibility Test Files

- `tests/a11y/auth-forms.a11y.test.tsx` — Register, Login, ForgotPassword, ResetPassword forms
- `tests/a11y/landing-and-shell.a11y.test.tsx` — Landing page and AppShell navigation
- `tests/a11y/phase2-panels.a11y.test.tsx` — Company verification and admin panels
- `tests/a11y/phase3-offers.a11y.test.tsx` — Candidate offers panel
- `tests/a11y/phase4-consent.a11y.test.tsx` — Consent and HR review panels
- `tests/a11y/phase5-evidence.a11y.test.tsx` — Fraud reports and appeals panels
- `tests/a11y/phase6-full-coverage.a11y.test.tsx` — Loading, empty, error, and success UI states

---

## 15. Project Structure

```
offertrust-platform/
├── .github/workflows/ci.yml     # GitHub Actions CI/CD pipeline
├── src/
│   ├── app/
│   │   ├── (auth)/               # Authentication pages (login, register, forgot/reset password)
│   │   ├── (dashboard)/          # Role-based dashboard pages (9 pages)
│   │   ├── api/                  # 35 Next.js API route files (45 HTTP handlers)
│   │   ├── layout.tsx            # Root layout with AuthProvider
│   │   └── page.tsx              # Landing page
│   ├── components/
│   │   ├── auth/                 # AuthProvider, LoginForm, RegisterForm, etc.
│   │   ├── admin/                # PlatformAdminPanel
│   │   ├── companies/            # CompanyVerificationPanel, CompanyAdminPanel
│   │   ├── consent/              # CandidateConsentPanel, HrConsentPanel
│   │   ├── evidence/             # FraudReportsPanel, CandidateAppealsPanel
│   │   ├── layout/               # AppShell with role-based navigation
│   │   ├── offers/               # CandidateOffersPanel
│   │   └── ui/                   # AlertBanner reusable component
│   ├── lib/                      # Core business logic (see Architecture section)
│   └── types/                    # TypeScript types + Zod schemas
├── tests/
│   ├── a11y/                     # 7 accessibility test suites
│   ├── e2e/                      # Full platform E2E journey test
│   ├── integration/              # 5 integration test suites
│   ├── security/                 # Security invariant + Firestore rules tests
│   ├── unit/                     # 5 unit test suites
│   └── helpers/                  # Fake gateway factory for test isolation
├── firestore.rules               # Firestore security rules
├── storage.rules                 # Firebase Storage rules (deny all client access)
├── next.config.ts                # Security headers, external packages
├── vitest.config.mts             # Test configuration
└── .env.example                  # Environment variable template
```

---

## 16. Getting Started

### Prerequisites

- **Node.js** ≥ 22
- **npm** ≥ 10
- A **Firebase project** with Authentication, Firestore, and Storage enabled

### Installation

```bash
# Clone the repository
git clone https://github.com/jaysrivastava10125/OfferTrust.git
cd OfferTrust

# Install dependencies
npm install

# Configure environment variables
cp .env.example .env.local
# Edit .env.local with your Firebase credentials (see Environment Variables section)

# Enable Firebase Authentication
# Firebase Console → Authentication → Get Started → Email/Password → Enable

# Run development server
npm run dev
```

### Production Build

```bash
npm run build
npm run start
# → http://localhost:3000
```

---

## 17. Environment Variables

Create `.env.local` by copying `.env.example`. All variables are documented below:

| Variable                                   |  Requirement   | Source                                        | Description                                                                        |
| ------------------------------------------ | :------------: | --------------------------------------------- | ---------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_FIREBASE_API_KEY`             |    Required    | Firebase Console → Project Settings → Web App | Firebase Web API key (`AIza...`)                                                   |
| `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`         |    Required    | Same                                          | `{project-id}.firebaseapp.com`                                                     |
| `NEXT_PUBLIC_FIREBASE_PROJECT_ID`          |    Required    | Same                                          | Firebase project ID                                                                |
| `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`      |    Required    | Same                                          | `{project-id}.firebasestorage.app`                                                 |
| `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID` |    Required    | Same                                          | Messaging sender ID                                                                |
| `NEXT_PUBLIC_FIREBASE_APP_ID`              |    Required    | Same                                          | Firebase App ID                                                                    |
| `FIREBASE_PROJECT_ID`                      |    Required    | Service Account JSON                          | Server-side project ID                                                             |
| `FIREBASE_CLIENT_EMAIL`                    |    Required    | Service Account JSON                          | Service account email                                                              |
| `FIREBASE_PRIVATE_KEY`                     |    Required    | Service Account JSON                          | RSA private key (keep `\n` escapes, wrap in `"..."`)                               |
| `FIREBASE_STORAGE_BUCKET`                  | Optional / App | Service Account JSON                          | Storage bucket name (defaults to project bucket when omitted)                      |
| `AUTH_SESSION_COOKIE_NAME`                 |   Defaulted    | App Config                                    | Session cookie name (default: `offertrust_session`)                                |
| `AUTH_SESSION_MAX_AGE_SECONDS`             |   Defaulted    | App Config                                    | Session lifetime in seconds (default: `432000` = 5 days)                           |
| `ALLOWED_ORIGINS`                          |   Defaulted    | Deployment URL                                | Comma-separated trusted origins for CSRF (default: `http://localhost:3000`)        |
| `GEMINI_API_KEY`                           | Optional (AI)  | Google AI Studio                              | Server-side Gemini API key for structured offer field extraction                   |
| `GEMINI_MODEL`                             |   Defaulted    | App Config                                    | Gemini model identifier (default: `gemini-2.5-flash`)                              |
| `GOOGLE_CLOUD_PROJECT`                     | Optional (OCR) | GCP Console                                   | GCP project ID for Cloud Vision OCR fallback (falls back to `FIREBASE_PROJECT_ID`) |
| `GOOGLE_APPLICATION_CREDENTIALS`           | Optional (OCR) | GCP Service Account                           | Path or credentials configuration for Cloud Vision OCR when outside GCP ADC        |

> **Security:** `.env.local` is listed in `.gitignore` and is never committed. The app displays a clear setup banner when Firebase keys are missing rather than failing silently.

---

## 18. Available Scripts

| Script                  | Description                                       |
| ----------------------- | ------------------------------------------------- |
| `npm run dev`           | Start Next.js development server with hot reload  |
| `npm run build`         | Create optimized production build                 |
| `npm run start`         | Start production server (`http://localhost:3000`) |
| `npm run lint`          | Run ESLint across the entire repository           |
| `npm run format:check`  | Verify Prettier formatting compliance             |
| `npm run format:write`  | Auto-fix formatting across all files              |
| `npm run typecheck`     | Run TypeScript compiler in check-only mode        |
| `npm test`              | Run full Vitest test suite (79 tests)             |
| `npm run test:coverage` | Run tests with V8 code coverage report            |

---

## 19. CI/CD Pipeline

Every push and pull request to `main` triggers the GitHub Actions pipeline (`.github/workflows/ci.yml`):

```
npm ci → format:check → lint → typecheck → test → build
```

All 6 gates must pass for the pipeline to succeed. The CI pipeline uses synthetic test configurations and isolated in-memory gateways (`InMemoryServerGateways`) to validate compilation, security invariants, accessibility, and full API flows deterministically.

---

## 20. Deployment

### Recommended: Google Cloud Run

```bash
# Build and deploy from source
gcloud run deploy offertrust \
  --source . \
  --region us-central1 \
  --allow-unauthenticated

# Set secrets via Cloud Secret Manager
gcloud secrets create FIREBASE_PRIVATE_KEY --data-file=private-key.txt
gcloud run services update offertrust \
  --set-secrets=FIREBASE_PRIVATE_KEY=FIREBASE_PRIVATE_KEY:latest

# Deploy Firestore and Storage rules
firebase deploy --only firestore:rules,storage
```

### Alternative: Vercel & Firebase App Hosting

- **Vercel**: Connect the repository, configure the environment variables in Project Settings (ensuring `ALLOWED_ORIGINS` includes your production URL and `FIREBASE_PRIVATE_KEY` preserves escaped newlines), and deploy Firestore/Storage rules via `firebase deploy --only firestore:rules,storage`.
- **Firebase App Hosting**: Connect the repository in **Firebase Console → App Hosting**, map environment secrets in Cloud Secret Manager, and deploy rules alongside the backend.

---

## 21. 3-Minute Demo Script

| Time          | Page                                                  | Demonstration                                                                                                                                                                                             |
| ------------- | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **0:00–0:30** | `/` → `/register`                                     | Show landing page with verification pipeline overview. Register as Candidate. Note that `PLATFORM_ADMIN` is never selectable.                                                                             |
| **0:30–1:15** | `/company-verification` → `/admin` → `/company-admin` | Show DNS TXT domain verification, Platform Admin company approval & admin provisioning, HR invite/member management in `/company-admin`, and ground-truth offer anchoring via `POST /api/company-offers`. |
| **1:15–2:00** | `/offers`                                             | Upload an offer letter PDF. Highlight SHA-256 hashing, `pdf-lib` metadata/font forensic signals, Gemini AI extraction, and deterministic CTC verification verdict.                                        |
| **2:00–2:35** | `/consent` → `/hr-review`                             | Show HR requesting field-level access, candidate granting partial consent (hiding `fixedVariableBreakdown`), HR seeing only approved fields, and instant `403` block upon revocation.                     |
| **2:35–3:00** | `/fraud-reports` → `/appeals`                         | Submit `.eml` evidence, lock an Evidence Bundle (SHA-256 manifest), demonstrate separation-of-duties enforcement, and show candidate appeal resolution.                                                   |

---

<p align="center">
  <strong>Built with ❤️ for fair, transparent, and verifiable recruitment.</strong>
</p>
