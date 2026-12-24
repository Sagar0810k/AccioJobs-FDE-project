# Dellivery NDR Rescue — Visual Assets & Diagrams

This directory contains hand-authored SVG diagrams and mermaid flowchart definitions for the project documentation. Real screenshots of the live deployment should be captured from the deployed URL and placed alongside these SVGs.

## Available Diagrams (SVG files)

| File | Description |
|---|---|
| `architecture.svg` | System architecture diagram (Next.js + Supabase + TMS client + LLM masking) |
| `one-turn-flow.svg` | Single-turn customer chat flow (message → rule → TMS write → outcome) |
| `scheduling.svg` | Cron job / tick scheduling diagram (pg_cron → /api/tick → orchestrator) |
| `landing.png` | **Live deployment screenshot** — capture from `https://acciojobs-fde-project.vercel.app/` |
| `customer-chat.png` | **Live deployment screenshot** — capture from `/c/<token>` chat view |
| `ops-queue.png` | **Live deployment screenshot** — capture from `/ops` queue view |
| `ops-detail.png` | **Live deployment screenshot** — capture from `/ops/<id>` detail view |
| `ops-takeover.png` | **Live deployment screenshot** — capture from takeover/release in ops detail |
| `demo-launcher.png` | **Live deployment screenshot** — capture from `/demo` launcher page |

> **To add new screenshots:** Open the live app in a browser and capture each section. Use the `browser` tool if available, or manually screenshot the deployed URL `https://acciojobs-fde-project.vercel.app/`. Save PNG files into `docs/images/` and reference them in markdown docs.

## Mermaid Flowcharts & Graphs

### 1. Rescue Docket Flow (3-step loop)

```mermaid
flowchart TD
    A[Failed NDR detected] --> B[Open tokenized chat in customer language]
    B --> C[Customer confirms next step (one question)]
    C -->|Yes| D[TMS write with idempotency key]
    D -->|Timeout/retry| D2[TMS retry with same key]
    D -->|Clear yes confirmed| E[Write outcome back to TMS]
    E --> F[Conversation closed or handed off to desk]
    F -->|Needs human| G[Ops console takes over]
    G -->|Release| H[Bot resumes handling]
    
    style A fill:#F4F5EF,stroke:#0B6B57,stroke-width:2px
    style B fill:#E7F2EE,stroke:#0B6B57,stroke-width:2px
    style C fill:#DCE3DA,stroke:#5F6F67,stroke-width:1px
    style D fill:#FFFFFF,stroke:#0B6B57,stroke-width:2px
    style E fill:#FFFFFF,stroke:#0B6B57,stroke-width:2px
    style F fill:#F4F5EF,stroke:#0B6B57,stroke-width:2px
    style G fill:#FFFFFF,stroke:#0B6B57,stroke-width:2px
    style H fill:#E7F2EE,stroke:#0B6B57,stroke-width:2px
```

### 2. Ops Authentication Flow

```mermaid
flowchart TD
    A[Incoming request] --> B{Auth method?}
    B -->|x-ops-password header| C[timing-safe compare]
    B -->|Bearer token| D[compare token to ENCRYPTION_KEY/OPS_PASSWORD]
    B -->|Basic auth| E[decode base64 user:password, compare]
    B -->|None| F[401 Unauthorized]
    
    C -->|Match| G[Authorize]
    D -->|Match| G
    E -->|Match| G
    
    G --> H[Load ops data]
    F --> I[Return 401 with www-authenticate header]
    
    style A fill:#F4F5EF,stroke:#0B6B57,stroke-width:2px
    style B fill:#E7F2EE,stroke:#0B6B57,stroke-width:2px
    style C fill:#D5F5E3,stroke:#10B981,stroke-width:2px
    style D fill:#D5F5E3,stroke:#10B981,stroke-width:2px
    style E fill:#D5F5E3,stroke:#10B981,stroke-width:2px
    style F fill:#FEE2E2,stroke:#EF4444,stroke-width:2px
    style G fill:#FFFFFF,stroke:#10B981,stroke-width:2px
    style H fill:#F0FDF4,stroke:#10B981,stroke-width:1px
    style I fill:#FEE2E2,stroke:#EF4444,stroke-width:2px
```

### 3. Evaluation Hooks Enable/Disable Flow

```mermaid
flowchart TD
    A[Vercel Production env] -->|ENABLE_EVAL_HOOKS=true| B[POST /api/eval/conversations returns 200]
    A -->|ENABLE_EVAL_HOOKS=false| C[POST /api/eval/conversations returns 404 not_found]
    B --> D[conversation_id + chat_url + messages]
    C --> E[Client shows: "Eval hooks are disabled"]
    D --> F[Demo launcher opens /c/<public_token>]
    E --> G[User guidance text displayed]
    
    style A fill:#F4F5EF,stroke:#0B6B57,stroke-width:2px
    style B fill:#DCFCFA,stroke:#059669,stroke-width:2px
    style C fill#F87171,stroke:#DC2626,stroke-width:2px
    style D fill:#FFFFFF,stroke:#0B6B57,stroke-width:2px
    style E fill:#FDE68A,stroke:#D97706,stroke-width:1px
    style F fill:#FFFFFF,stroke:#0B6B57,stroke-width:2px
    style G fill:#FDE68A,stroke:#D97706,stroke-width:1px
```

### 4. Conversation Timeline Events

```mermaid
graph TB
    direction TB
    NDR[NDR Trigger] -->|Webhook| TMS[TMS System]
    TMS -->|Token + AWB| Chat[Tokenized Chat /c/token]
    Chat -->|Messages| Orchestrator[Orchestrator (rules engine)]
    Orchestrator -->|Events| Timeline
    Timeline -->|ops_takeover| Ops[Ops Console /ops]
    Timeline -->|ops_release| Bot[Bot Resumes]
    Orchestrator -->|Desk message| Chat
    Chat -->|Customer reply| Orchestrator
    
    classDef default fill:#F4F5EF,stroke:#0B6B57,stroke-width:1px,color:#12231D;
    classDef primary fill:#E7F2EE,stroke:#0B6B57,stroke-width:2px,color:#0B6B57;
    classDef secondary fill:#DCE3DA,stroke:#5F6F67,stroke-width:1px,color:#5F6F67;
    
    class NDR primary
    class TMS primary
    class Chat secondary
    class Orchestrator primary
    class Timeline secondary
    class Ops primary
    class Bot primary
    class secondary
```

### 5. System Architecture (SVG source)

```mermaid
flowchart LR
    subgraph Frontend
        A[Next.js App Router] -->|Tailwind CSS| B[UI Components]
        B -->|Server Components| C[Pages: /, /demo, /ops, /c/token]
    end
    
    subgraph Backend
        D[Node.js API Routes] -->|pg| E[Supabase PostgreSQL]
        D -->|pg_net| F[pg_cron Scheduler]
        D -->|node:crypto| G[Encryption/Decryption]
    end
    
    subgraph External
        H[TMS Sandbox] -->|NDR + Key| D
        I[Gemini LLM] -->| masked prompts| D
    end
    
    C -->|Auth: x-ops-password| D
    C -->|Chat API: /api/chat/token| D
    
    style Frontend fill:#E7F2EE,stroke:#0B6B57,stroke-width:2px,stroke-dasharray: 5 5
    style Backend fill:#DCE3DA,stroke:#5F6F67,stroke-width:2px
    style External fill:#F4F5EF,stroke:#0B6B57,stroke-width:2px
```

## How to Add New Diagrams

1. **Write mermaid syntax** like the examples above into `.md` files or dedicated diagram files
2. **Convert to SVG** using a mermaid CLI or online renderer if static assets are needed
3. **Reference in markdown** with the file path, e.g., `![Rescue docket flow](architecture.svg)`
4. **For screenshots:** Capture from the live deployment and save as PNG into `docs/images/`

## Current SVG Assets

All SVG files in `docs/images/` were hand-drawn with Inkscape/Figma to match the docket/paper/ink/teal/marigold design system. They complement the mermaid diagrams above for documentation consistency.

> **Note:** Real-time browser screenshots of the live deployment should be added to `docs/images/` to complement the diagram assets. The live URL is `https://acciojobs-fde-project.vercel.app/`.