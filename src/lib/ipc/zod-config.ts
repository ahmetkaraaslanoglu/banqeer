import { z } from "zod";

// Zod 4 probes `new Function("")` to decide whether to JIT-compile object
// parsers. Under Banqeer's CSP (no 'unsafe-eval') the probe is blocked and
// reported as a CSP violation, so the JIT is turned off (task 0001, Q16).
z.config({ jitless: true });
