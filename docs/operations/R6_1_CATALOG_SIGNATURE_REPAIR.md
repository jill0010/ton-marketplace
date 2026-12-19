# R6.1 inventory signature resolution repair — pending offline CI

Failed baseline 8ffbff517684245b17ecd1286ddc081780fb0428, focused run 50306100332, job 155172131369:
- Actual prior business reader, purchase intent and wallet/account/channel regression completed; final 64 workspace ACL and forced lab cleanup passed.
- Collector failed at its first original-signature lookup: AssertionError: historical signature absent in final assembled lab: public.v4_auction_alert_preference(text,uuid,uuid,boolean).
- Full-project workflow 50306100217 passed all five jobs; focused proof passed; focused revocation-lab failed; its final HTTP lock step skipped.

The historical inventory was emitted via regprocedure text, while the new catalog renders signatures with oidvectortypes, which normally inserts spaces following commas. Text equality is not the database identity of a function. The candidate repair resolves each schema-qualified signature using PostgreSQL to_regprocedure in a read-only transaction, matches the actual catalog OID, requires 27 unique non-null matches, and independently verifies roundtrip identity of both signature renderings. No missing or ambiguous functions are accepted; no name-only or approximate match. Reverse-edge roots and comparison of final legacy invokers use the actual catalog signatures. All previous closure/permission checks and read-only catalog/source scan remain. A genuinely absent original signature still fails with explicit diagnostics.

No business functions, roles, ACLs, data, migrations, dependencies, test isolation or release gates modified. R5 remains frozen. R6.1 closeout requires actual green CI and final catalog/source evidence review; remaining implementation and unresolved lexical candidates are handed to bounded R6.2 work, not treated as accepted. Production NO_GO.
