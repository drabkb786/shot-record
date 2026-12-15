# Phase 02 handoff · Project safety and compatibility

[Phase 01 report](README.md) · [Reproduction data](TESTS.md) · [Roadmap](../../../ROADMAP.md)

**Historical Phase 01 proposal** · See the [Phase 02 guide](../phase-02/README.md) and [test results](../phase-02/TESTS.md) for implemented behavior. The tables below retain the original design goals, including work assigned to later phases.

## First regression to fix

The current reader rejects lists above 500 even though the serializer can write them. A user can reach this condition with a few normal imports. The project must remain recoverable even when the next save would exceed a documented limit.

1. Copy the 500/501 test from [the research harness](../../../tests/research/baseline.cjs) into a product regression. Add an actual Electron round trip with real image probing and a comparison of the final timeline, bin and file digests.
2. Introduce one validation contract for save, autosave, restore and open. Check serialized byte length and item limits together. Cover the existing 6,000,000-byte boundary for project reads. The 200-item import batch limit and the number of assets retained in a project are independent.
3. Recover older oversized manifests through a bounded reader. Load the manifest first, then inspect referenced media incrementally. Preserve the source document and support a recovered copy. Never silently discard unplaced media to reach a limit.
4. Validate a staged save with the same decoder used on reopen before replacing a known-good file. Only clear the dirty state for the revision that actually committed. A failure must leave prior saves and recovery candidates available.

## Storage choice

| Option | Strength | Cost or failure mode | Decision |
| --- | --- | --- | --- |
| Current single JSON project and shared autosave | Simple inspection and easy copying | One shared draft, path-based identity, no recovery generations | Keep version 1 as an import fixture |
| Versioned JSON snapshots plus per-project recovery revisions | Direct migration from the existing serializer. A complete snapshot can be validated independently. | Full rewrites and revision storage can grow with project complexity | First prototype, with retention by count and byte budget |
| Embedded project database | Transactions and incremental changes could suit dense timelines | Adds schema migrations and live database backup behavior to opening, copying and recovery | Benchmark if large-history tests show snapshot costs are unacceptable |
| Interchange timeline as the native document | Helpful for transferring edits between tools | Needs custom metadata for capture state, effects, AI results and recovery history | Keep interchange as a future adapter |

These are engineering tradeoffs. The storage alternatives have not been benchmarked against each other. For a database experiment, review [atomic commit](https://www.sqlite.org/atomiccommit.html) and [consistent live backup](https://www.sqlite.org/backup.html). For time ranges, see [OpenTimelineIO](https://opentimelineio.readthedocs.io/en/latest/tutorials/time-ranges.html).

## Proposed data contract

| Record | Required behavior |
| --- | --- |
| Document | Keep format version, immutable project ID, revision and parent revision. A duplicate gets a fresh project ID. Preserve compatible extensions. Open unsupported versions read-only or offer an explicit conversion copy. |
| Asset | Distinguish a stable media ID from its current path. Keep relative path, content fingerprint, stream metadata and rotation. Use size and timestamps to shortlist candidates, then verify identity. A renamed file and a different file with the same name are distinct cases. |
| Take | Link original screen, optional camera, mic and system sound as a recording group. Preserve each stream’s source start, device timing, pauses and discontinuities. Accommodate older recordings with only a mixed track. |
| Edit | Keep clip ID, source ID, track ID, source in/out, sequence placement, speed, links and transition handles. Map ranges as start-inclusive, end-exclusive values at explicit rates. Derive frame counts and audio sample counts from cumulative boundaries. |
| Layer or marker | Specify timeline, source or clip attachment. On duplicate, split and trim, define how each anchor behaves. Preserve a warning and a way to recover items outside the active output range. Existing beta layers default to timeline anchoring. |
| Effects | Keep operator version, coordinate space, order, units and keyframes. Retain unknown operators as disabled editable data. Warn on export if an unavailable operator affects the result. |
| Recovery | Separate named saves, verified backups and draft generations per project. Use a lock for active writers and detect an externally changed document before replacement. A stale lock requires an explicit recovery decision. |
| Portable package | Include an inventory and relative paths to selected originals, narration and other required assets. Preserve hashes, exclude disposable caches and allow missing files to remain offline. Prevent outside paths and name collisions during extraction. |

## Failure and acceptance matrix

| Scenario | Required outcome |
| --- | --- |
| Disk fills or access is denied during save | Previous save reopens, current edit remains dirty and retry or Save As is available |
| Process exits with a partial temporary document | Ignore the invalid candidate, report the most recent validated revision and retain the original |
| Process exits after completing a temporary file | Offer a newer recoverable copy after schema and revision checks. Never overwrite a later named save automatically. |
| Process exits just after replacement | Reopen the committed document and deduplicate stale candidates |
| Edit arrives while a prior save is pending | Newer edit stays dirty. An older completion cannot erase its recovery state. |
| Two unnamed projects or two writers | Drafts remain distinct. The second writer cannot silently replace the first writer’s work. |
| Project moved to another drive | Resolve a relative package first, then locate candidates by verified identity. Ask before substituting a mismatch. |
| Source drive disconnected | Open offline with placeholders, preserve edits and block unintended low-resolution final export |
| Two sources share a filename | Keep separate identities in the bin and in portable packages |
| Unknown fields or future version | Preserve extensions across round trips. Do not silently downgrade an unsupported document. |
| Version 1 Studio and classic .nowayshot projects | Keep originals byte-for-byte. Open supported projects and retain the classic path for unsupported legacy edits. |
| Multiple saves, undo, redo and rollback | Reopening each selected revision restores its edit graph and media identity. Apply retention only after another verified revision exists. |

**Exit evidence** — Run the matrix on Windows with disposable copies. Compare project structure and original media hashes, measure save and reopen time and memory for small and large projects, and verify that recovery works from a clean profile. Publish results with known limitations before marking Phase 02 complete.
