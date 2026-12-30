# Cross-Examine (Kairos 2027)

AI-powered legal case study and courtroom preparation workspace for organizing litigation bundles, building chronologies, spotting potential contradictions, checking date-sensitive IPC/BNS references (effective July 1, 2024), and testing client-side PII masking.

- **Live Demo:** https://cross-examine-2027-1.onrender.com/
- **Team:** CubicSolution (Jaisree R, Devisri T, Angelin Thiya E) — Idhaya Engineering College for Women

## Sample Test Bundles (Synthetic / Mock Data)

All mock contact details, IDs, and case notes in `Sample Test Case Files/` are synthetic dummy values safe for judges to download and upload:

- `mock_fir.pdf`, `mock_medical.pdf`, `mock_stmt.pdf` — multi-file bundle for chronology and contradiction checks
- `mock_pii_ipc_pre_cutoff.pdf` — pre-July 1, 2024 IPC check and PII masking test
- `mock_pii_bns_post_cutoff.pdf` — post-July 1, 2024 BNS/IPC cutoff mismatch check and PII masking test
- `real_case_wp_md_16858_2021.pdf` — multi-page Madras High Court writ order check

## Quick Judge Check

1. Open the Live Demo URL in an Incognito window (free-tier instances may take ~50s on cold start).
2. Download one or more files from `Sample Test Case Files/` and upload them in the workspace.
3. Verify the overview, chronology, IPC/BNS verification, and PII masking views.
