# domutils compatibility exports

The upstream domutils releases through 4.0.2 are affected by multiple denial-of-service advisories. The existing Cheerio, css-select and HTML parser dependencies expect legacy predicate exports from domutils 2/3. domutils 4 removes those exports. This package simply re-exports the **complete patched upstream domutils 4.1.2** and the legacy predicates from domhandler 6.0.1. No vulnerable domutils implementation is copied or included, and the upstream package remains a pinned npm dependency in the lockfile.

Remove the override and this package once the upstream dependency graph supports a fixed domutils version and all extraction, rendering, and audit checks pass without it. The parse5 override is separate and should also be removed when upstream consumers support a fixed version.
