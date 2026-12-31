# VIMS Events — Complete Product Flow & System Architecture

> **Architecture Lock (Non-Negotiable):**
> - **Frontend ONLY:** Flutter (Dart — Flutter Web production target, Android/iOS ready) with floating Glass Navigation Bar and Light/Dark/System themes.
> - **Backend ONLY:** Rust (`Axum 0.8` + `Tokio` + `SQLx`) — **NO** NestJS, Node.js backend, Express, Python, or FastAPI sidecars.
> - **Database:** PostgreSQL (SQLx migrations, relational FKs, indexes, event-specific registration constraints).
> - **AI OCR:** Gemini Vision API invoked exclusively server-side from Rust (`x-goog-api-key` header; key never exposed to Flutter).
> - **OTP Delivery:** MSG91 SMS OTP (primary for Attendee mobile entry) + SMTP Email OTP (Organiser verification & email flows), stored strictly as SHA-256 hashes with expiry, cooldown, and attempt lockouts.
> - **Reference Branch:** `deeksha_event` (`origin/deeksha_event`).

---

## 1. Attendee Portal Flowchart

### 1A. Event QR Entry, Mobile SMS OTP & Registered vs. Unregistered Paths

```mermaid
flowchart TD
    A["Attendee Opens Portal or Scans Event QR"] --> B["Resolve Secure Event Identifier / Slug via Rust API"]
    B --> C{"Event Published, Open & Valid?"}
    C -- "No (Draft / Pending / Rejected / Closed / Invalid)" --> C1["Display Clear Event Unavailable Message"]
    C -- "Yes (PUBLISHED)" --> D["Enter Registered Mobile Number + Country Code"]

    D --> E["Validate Format - No PII or Existence Disclosed Pre-OTP"]
    E --> F["Rust Generates 6-Digit OTP, Stores SHA-256 Hash + Expiry + Attempt Limit"]
    F --> G["Dispatch Real SMS OTP via MSG91 API"]
    G --> H["Attendee Enters 6-Digit OTP (Resend Cooldown + Retry Handling)"]
    H --> I{"Rust Verifies OTP Hash, Expiry & Attempt Limit"}
    I -- "Invalid / Expired / Locked" --> H1["Show Clear Error + Retry or Resend After Cooldown"]
    H1 --> H
    I -- "Verified" --> J["Event-Specific Registration Check in PostgreSQL (Verified Mobile + Event ID)"]

    J --> K{"Already Registered for THIS Specific Event?"}

    %% REGISTERED PATH
    K -- "YES - Registered Attendee" --> R1["Load Existing Event Registration & Saved Business Profile"]
    R1 --> R2["Business Details Screen (Update Missing Info - Skip Registration Form)"]
    R2 --> R3{"Fill Method Choice"}
    R3 -- "Upload / Snap Visiting Card" --> R4["Upload Image to Rust Backend -> Server-Side Gemini OCR"]
    R4 --> R5["Extract Name, Designation, Company, Mobile, Email, Website, Address, LinkedIn"]
    R5 --> R6["Attendee Reviews & Edits Extracted Fields (Never Auto-Saved Unreviewed)"]
    R3 -- "Manual Entry / Keep Existing" --> R6
    R6 --> R7["Save Confirmed Business Details to PostgreSQL"]
    R7 --> HOME["Enter Attendee Home (Event Checked-In + JWT Issued)"]

    %% UNREGISTERED PATH
    K -- "NO - Not Registered for This Event" --> U1["Show Clear Notice: Not Registered for This Event"]
    U1 --> U2{"Event Capacity Available?"}
    U2 -- "Full" --> U2F["Display Event Full Message - Block Registration"]
    U2 -- "Available" --> U3["Event Registration Form (Full Name, Verified Mobile, Email, Company, Designation, Event Fields)"]
    U3 --> U4["Validate Form & Save Event Registration in PostgreSQL (Prevent Duplicate Registration)"]
    U4 --> U5["Navigate to Business Details Completion"]
    U5 --> U6{"Fill Method Choice"}
    U6 -- "Upload / Snap Visiting Card" --> U7["Upload Image to Rust Backend -> Server-Side Gemini OCR"]
    U7 --> U8["Extract Structured Fields -> Attendee Reviews & Confirms"]
    U6 -- "Manual Entry" --> U8
    U8 --> U9["Save Confirmed Business Details to PostgreSQL"]
    U9 --> HOME
```

### 1B. Attendee Home Navigation, Networking Privacy & Post-Login Flows

```mermaid
flowchart TD
    HOME["Attendee Portal - Floating Glass Navigation Bar"] --> T1["1. Home Dashboard"]
    HOME --> T2["2. Connected Persons"]
    HOME --> T3["3. QR Scanner"]
    HOME --> T4["4. My Events"]
    HOME --> T5["5. Profile & Settings"]
    HOME --> BELL["Notifications Bell (WebSocket Realtime + Announcements + Requests)"]

    %% HOME
    T1 --> T1A["Welcome + Upcoming Registered Events + Event Details"]
    T1 --> T1B["Live Organiser Announcements + Connection Activity + Quick QR Shortcut"]

    %% CONNECTED PERSONS & PRIVACY GATE
    T2 --> C_IN["Incoming Requests (Accept / Decline with Confirmation)"]
    T2 --> C_OUT["Sent Requests (Status Tracking + Withdraw Pending)"]
    T2 --> C_ACC["Connected Persons (Search Accepted Connections)"]

    C_IN --> PRIV{"Connection Request Accepted? (Enforced on Rust Backend)"}
    C_OUT --> PRIV
    T4_MEM["Event Community Member List"] --> PRIV

    PRIV -- "BEFORE ACCEPTANCE (NONE / PENDING / DECLINED)" --> LOCKED["RESTRICTED ACCESS ONLY:\n- Name\n- Company\n- Designation\nBLOCKED (HTTP 403): Phone, Email, Address, Website, LinkedIn, vCard, Private Chat"]
    PRIV -- "AFTER ACCEPTANCE (ACCEPTED)" --> UNLOCKED["FULL PERMITTED ACCESS UNLOCKED:\n- Full Contact Details (Phone, Email, Website, LinkedIn, City)\n- 1-to-1 Private Chat (WebSocket + Persisted History)\n- vCard Download (.vcf) & Permanent My Contacts"]

    %% QR SCANNER
    T3 --> Q1["Device Camera Permission Flow + Live QR Scan (HTTPS)"]
    T3 --> Q2["Manual Event Code / Link Fallback"]
    Q1 --> Q3["Validate QR (Handle Invalid / Expired / Already Joined) -> Event-Specific Mobile OTP Flow"]
    Q2 --> Q3

    %% MY EVENTS + DISCOVERY
    T4 --> E1["My Events: Active / Upcoming / Past + Registration Status"]
    T4 --> E2["Discover Other Published Events (Browse, Capacity Check, Register)"]
    E1 --> E3["Event-Specific Private Community (Event Info, Announcements, Member List, QR Entry)"]
    E3 --> T4_MEM

    %% PROFILE & SETTINGS
    T5 --> P1["Personal & Business Info + Edit Profile + Photo"]
    T5 --> P2["Interactive Digital Business Card + Visiting-Card Upload (Gemini OCR) + Saved Contacts"]
    T5 --> P3["Profile Settings: Light / Dark / System Theme, Notification Prefs, Privacy, Account, Logout"]
```

---

## 2. Organiser Portal Flowchart

```mermaid
flowchart TD
    O_START["Organiser Portal Entry"] --> O_CHOICE{"Existing Approved Organiser?"}

    %% REGISTRATION (NO ADMIN APPROVAL FOR ACCOUNT CREATION — ONLY FOR EVENT PUBLISHING)
    O_CHOICE -- "No - New Organiser" --> OR1["Organiser Registration Form (Name, Organisation, Email, Mobile, Password)"]
    OR1 --> OR2["Rust Sends Real Email OTP via SMTP (Hashed + Expiry + Cooldown)"]
    OR2 --> OR3["Verify Email OTP"]
    OR3 --> OR6["Organiser Account Activated Immediately in PostgreSQL (No Admin Approval Needed for Account)"]
    OR6 --> O_LOGIN["Organiser Login (Email + Password -> JWT)"]

    O_CHOICE -- "Yes" --> O_LOGIN

    %% ORGANISER DASHBOARD
    O_LOGIN --> O_DASH["Organiser Portal - Floating Glass Navigation Bar"]

    O_DASH --> OD1["Dashboard & Real PostgreSQL Analytics"]
    OD1 --> OD1A["Event Overview: Total, Live, Upcoming, Past, Pending, Rejected"]
    OD1 --> OD1B["Attendance KPIs: Registered, Checked-In, Attendance Percentage"]
    OD1 --> OD1C["Charts & Insights: Registration/Attendance Trends, Company & Designation Breakdown, Date Filters"]

    O_DASH --> OD2["Create & Manage Events"]
    OD2 --> EV1["Create / Edit Event (Name, Desc, Category, Start/End Validation, Venue, Capacity, Reg Settings, External URL, Banner)"]
    EV1 --> EV2["Event Saved as DRAFT or Submitted as PENDING_APPROVAL"]
    EV2 --> GATE{"MANDATORY SUPER ADMIN APPROVAL GATE (Enforced by Rust Backend)"}
    GATE -- "Rejected (Mandatory Reason)" --> EV_REJ["Status: REJECTED - Organiser Edits Details & Resubmits"]
    EV_REJ --> GATE
    GATE -- "Approved" --> EV_PUB["Status: PUBLISHED - Publicly Discoverable + Event QR Unlocked"]

    EV_PUB --> OD3["Published Event Operations (Live & Upcoming)"]
    OD3 --> OP1["Generate & Share Event QR Code + Formal Invitation Templates"]
    OD3 --> OP2["Attendee Management (Search, Filter, Details - Scoped Strictly to Own Events)"]
    OD3 --> OP3["Live Check-In Management (Check-In / Undo, Prevent Duplicates, Live Counts)"]
    OD3 --> OP4["Event Alerts & Announcements (Send to Event Attendees + Delivery History)"]
    OD3 --> OP5["Excel Attendee Import (Validate, Detect Duplicates) & Excel .xlsx Export"]

    O_DASH --> OD4["Past Events & Reporting"]
    OD4 --> PE1["Past Event Summary: Registrations, Attendance, Analytics, Attendee List"]
    OD4 --> PE2["Export Valid Excel (.xlsx) Attendee & Event Reports from Rust"]

    O_DASH --> OD5["Organiser Profile & Settings"]
    OD5 --> PR1["Edit Organiser / Business Details & Organisation Logo"]
    OD5 --> PR2["Organiser Digital Business Card (Preview, Download, Share)"]
    OD5 --> PR3["Theme Preferences (Light / Dark / System), Notifications & Logout"]
```

---

## 3. Super Admin Portal Flowchart

```mermaid
flowchart TD
    SA_LOGIN["Super Admin Login (Verified Admin Credentials -> Super Admin JWT)"] --> SA_NAV["Super Admin Console - Structured Navigation"]

    SA_NAV --> A1["1. Platform Dashboard & Analytics"]
    A1 --> A1A["KPIs: Total Attendees, Organisers, Events (Live / Upcoming / Past / Pending), Active vs Suspended/Blocked Accounts"]
    A1 --> A1B["Platform Growth Charts, Registration & Event Activity Trends, Date Filters"]

    SA_NAV --> A2["2. Event Approvals Hub (Mandatory Gate Before Event Publishing)"]
    A2 --> A2_EV["Event Submission Approvals Queue"]
    A2_EV --> A2_E_DEC{"Admin Decision (Required Before Any Event Publishes)"}
    A2_E_DEC -- "Approve" --> A2_E_APP["Set Status PUBLISHED + Unlock Event QR + Notify Organiser + Log Audit Trail"]
    A2_E_DEC -- "Reject (Mandatory Reason >= 3 Chars)" --> A2_E_REJ["Set Status REJECTED + Persist Reason + Notify Organiser + Log Audit Trail"]

    SA_NAV --> A3["3. Event Management"]
    A3 --> A3A["View All Events (Search, Filter by Status), Inspect Event & Organiser Details, Attendance Stats, Monitor Live Events, Archive Events"]

    SA_NAV --> A4["4. Organiser Management"]
    A4 --> A4A["Search & Filter Organisers, View Organisation Profile & Owned Events, Suspend / Reactivate / Block / Controlled Delete (Audit Logged)"]

    SA_NAV --> A5["5. Attendee & User Management"]
    A5 --> A5A["Search & Filter All Users/Attendees, View Permitted Profile & Participation History"]
    A5A --> A5B["Account Controls: Activate / Suspend / Block / Unblock (Revoke Refresh Tokens + Prevent Admin Self-Block)"]

    SA_NAV --> A6["6. Analytics, Reports & Exports"]
    A6 --> A6A["Platform, Event, Organiser & Attendee Reports + Valid Excel (.xlsx) & CSV Exports (Secrets/OTPs Never Exposed)"]

    SA_NAV --> A7["7. Audit Trail"]
    A7 --> A7A["Immutable Chronological Log of Approvals, Rejections, Suspensions, Blocks, Deletions & Key Admin Actions (Search + Filter)"]

    SA_NAV --> A8["8. Settings & Profile"]
    A8 --> A8A["Platform Settings, System Status Overview, Theme Preferences & Secure Logout"]
```

---

## 4. Overall System Architecture Diagram (Flutter + Rust ONLY + PostgreSQL)

```mermaid
flowchart LR
    subgraph CLIENT["Flutter Frontend ONLY (Dart - Web Production + Android/iOS Ready)"]
        FL_ATT["Attendee Portal\n(QR Scanner, Mobile OTP, Business Card, Communities, Connections, Chat)"]
        FL_ORG["Organiser Portal\n(Dashboard Analytics, Event Management, Check-In, Alerts, Excel, Digital Card)"]
        FL_ADM["Super Admin Portal\n(Approvals, User/Organiser/Event Governance, Reports, Audit Trail)"]
        FL_UI["Shared VIMS Design System\n(Floating Glass NavBar, Light/Dark/System Themes, Responsive Layouts)"]
    end

    subgraph RUST["Rust Backend ONLY (Axum 0.8 + Tokio + SQLx) - NO Node / NestJS / Python"]
        API_GW["HTTP REST Router (/api/v1/*) + Strict CORS + Rate Limiting"]
        AUTH_MOD["Auth, JWT & RBAC Middleware\n(Attendee / Organiser / Super Admin + Event Ownership & Pre-Accept Privacy Guards)"]
        OTP_MOD["OTP Engine\n(6-Digit Generator, SHA-256 Hashing, Expiry, Cooldown, Attempt Lockout)"]
        BIZ_MOD["Domain Modules\n(Events, Approvals, Check-In, Connections, Analytics, Excel .xlsx Writer, Audit Logs)"]
        OCR_MOD["Rust Visiting-Card OCR Service\n(Image Validation + Server-Side Gemini Vision Client - Key Kept Secret on Server)"]
        RT_MOD["WebSocket (/ws) & SSE Realtime Hub\n(Authenticated Channel Isolation: Private Chat, Connection Updates, Event Alerts)"]
        STORE_MOD["File Storage Module\n(Event Banners, Logos, Visiting-Card Uploads, Generated Excel / vCard Streams)"]
    end

    subgraph DATA["Primary Data Store"]
        PG[("PostgreSQL 17\n(SQLx Migrations, Relational FKs,\nEvent-Specific Registrations,\nConnections, Chat, Audit Logs)")]
    end

    subgraph EXT["External Cloud Integrations (Called Strictly from Rust)"]
        MSG91["MSG91 SMS API\n(Real Attendee Mobile OTP)"]
        SMTP["SMTP Email Server (SSL/465)\n(Real Organiser & Account Email OTP)"]
        GEMINI["Google Gemini Vision API\n(x-goog-api-key Header -> Structured Card JSON)"]
    end

    FL_ATT & FL_ORG & FL_ADM --> FL_UI
    FL_UI -- "HTTPS JSON REST (Bearer JWT)" --> API_GW
    FL_UI -- "WSS Realtime (JWT Auth)" --> RT_MOD

    API_GW --> AUTH_MOD
    AUTH_MOD --> OTP_MOD
    AUTH_MOD --> BIZ_MOD
    AUTH_MOD --> OCR_MOD
    AUTH_MOD --> STORE_MOD

    OTP_MOD -- "Send SMS OTP" --> MSG91
    OTP_MOD -- "Send Email OTP" --> SMTP
    OCR_MOD -- "Server-Side Vision Request" --> GEMINI

    AUTH_MOD & OTP_MOD & BIZ_MOD & RT_MOD --> PG
    BIZ_MOD -- "Publish Scoped Events" --> RT_MOD
```

### Permission & Privacy Enforcement Matrix (Rust Server-Side)

| Resource / Action | Unauthenticated | Authenticated Attendee (Not Connected) | Authenticated Attendee (Accepted Connection) | Event Owner Organiser | Super Admin |
|---|---|---|---|---|---|
| Public Published Events Discovery | Allowed (Public fields only) | Allowed | Allowed | Allowed | Allowed |
| Unpublished / Pending / Rejected Events | Blocked (`404`) | Blocked (`404`) | Blocked (`404`) | Own events only | Allowed |
| Other Attendee Name / Company / Designation (Same Event) | Blocked (`401`) | Allowed | Allowed | Own event members | Allowed |
| Other Attendee Phone / Email / Address / Website / LinkedIn | Blocked (`401`) | **Blocked (`403` / Omitted)** | **Allowed** | Own event members | Allowed (Permitted fields) |
| 1-to-1 Private Chat & Contact vCard (`.vcf`) | Blocked (`401`) | **Blocked (`403`)** | **Allowed** | N/A | N/A |
| Approve / Reject Events & Organiser Applications | Blocked (`401`) | Blocked (`403`) | Blocked (`403`) | Blocked (`403`) | **Allowed (Audit Logged)** |
| Manage / Export Event Attendees & Check-In | Blocked (`401`) | Blocked (`403`) | Blocked (`403`) | **Own events only (IDOR guarded)** | Allowed |
| Suspend / Block Users & Organisers | Blocked (`401`) | Blocked (`403`) | Blocked (`403`) | Blocked (`403`) | **Allowed (Self-block prevented)** |
