# Sprout memory model & garbage-collector design

**Status: IMPLEMENTED in v0.1.0; extended to strings in v0.1.3** (this document is the
design it was built from). Lists, maps, environments, lambda closures, **and heap strings**
are now collected by a conservative mark-sweep GC. Strings were the planned next slice: every
`Value`'s text is a GC-owned copy (`vstr` copies into a `GC_STR`), so strings are marked and
swept alongside the values that hold them — while the strings that map keys, environment
names, and the module tables own stay plain `malloc` (they live where the conservative scan
never reaches, so the GC must not touch them). The guiding principle held: **for a beginner language, a crash is
far worse than a leak — the collector never frees a live object, even at the cost of
over-retaining.** It is validated in CI by AddressSanitizer running the whole suite
*twice* — once normally and once in **stress mode** (collect on every statement, so any
missing root frees a live object and ASan catches the use-after-free).

The motivation: before this, the interpreter freed nothing, which is fine for short
scripts (the OS reclaims on exit) but a blocker for **long-running programs** — a REPL
session, a big loop, the future web `kind`/server with its per-request churn.

## The heap (what the GC manages)

Five heap object types form a reference graph:

| Object | Struct | Points to |
| --- | --- | --- |
| `SList` | `{ Value *items; int n, cap; }` | each `Value` → list/map/task/string |
| `SMap` | `{ char **keys; Value *vals; int n, cap; }` | `keys` → strings, `vals` → Values |
| `Env` | `{ Var *vars; int n, cap; Env *parent; }` | each `Var` = (name string, Value), plus `parent` |
| `TaskDef` (lambda) | `… Env *home; Env *file_env;` | `home`/`file_env` → Env (the closure) |
| heap strings | `char *` (from `dup_str`/`stringify`) | — |

The internal arrays (`items`, `keys`/`vals`, `vars`) are **owned** by their object and
freed with it — they are not separately collected.

**Must NOT be touched** (allocated once, live for the whole program): the AST
(`Expr`/`Stmt`), token text, the global `tasks[]` array of *named* tasks, and interned
keyword strings. String `Value`s that point into the AST (string literals) are likewise
never freed — only *heap* strings are. The registry (below) is what tells them apart.

**Cycles are possible** — a closure can capture an environment that transitively holds
the closure (`TaskDef.home` → `Env` → `Var` → `Value(V_TASK)` → same `TaskDef`). This
rules out plain reference counting (it would leak every such cycle) and points squarely
at **tracing (mark-sweep)**, which collects cycles naturally.

## Roots

- **Precise global roots** (enumerated directly): `global_env`, `cur_file_env`,
  `g_mods[].env`, every `tasks[].home` / `tasks[].file_env`, and `g_fail_override`
  (the active `fail` map).
- **Transient roots — the hard part.** During `eval`, live `Value`s sit in C locals
  (`apply_arith`'s `l`/`r`; builtin `a[16]`; the `for each`/comprehension iterable `it`;
  `match`'s `subj`; `reduce`'s `acc`; index `c`/`ix`; half-built list/map elements). A
  collection that runs mid-eval could free an object reachable only through one of these.

## Approach: conservative mark-sweep

Two ways to capture the transient roots were evaluated:

1. **Precise + shadow stack** — push/pop every eval temporary onto a side stack.
   *Rejected as the primary design:* it must instrument every temporary (miss one →
   use-after-free), and Sprout's `setjmp`/`longjmp` error handling can skip the matching
   `pop`s on unwind, corrupting the stack. Too fragile for a correctness-first collector.

2. **Conservative stack scan** — at GC time, treat any aligned word on the C stack (and
   in registers) that equals a registered object pointer as a root. **Chosen.** It needs
   *zero* eval instrumentation, is immune to the `longjmp` problem, and **cannot free a
   live object**. The costs — slight over-retention from false-positive pointers, and
   platform-specific stack bounds — are acceptable for this language.

### Mechanism

- **Allocation registry + header.** (Small objects now live in pages - see "Pages" below; what
  follows describes the scheme that large objects, and every object under AddressSanitizer, still
  use.) Every collectible allocation goes through
  `gc_alloc(type, size)`, which prepends a small `{ type_tag; mark; }` header and records
  the object in a registry. `list_new`/`map_new`/`env_new`/the lambda `TaskDef` malloc/
  `dup_str` route through it.
- **Roots.** Flush callee-saved registers to a `jmp_buf` via `setjmp` (the Boehm
  technique), then scan from a stack base captured at interpreter entry to the current
  stack pointer; mark any word matching a registered pointer **or the header just before
  one** (a compiler may keep only the allocation's base address in a register and re-derive
  the object pointer from it — MSVC /O2 did, and a call frame was freed while it was still
  running). The low end of the range is the address of a local in a separate, never-inlined
  function (`gc_scan_stack`), so the collector's own frame — the registers it saved, the
  locals it spilled — is always inside the range. Then mark the precise global roots above.
- **Mark.** Recurse `Env → vars → Value`, `SList → items`, `SMap → vals` (+ key strings),
  `TaskDef → home/file_env`. The mark bit makes it terminate on cycles.
- **Sweep.** Free every registered object whose mark is clear; clear marks for the rest.
  This is the only walk over all objects in a collection: the set used to recognise object
  addresses is kept up to date as objects are made (`gc_alloc` inserts) and refilled with the
  survivors as the sweep meets them, so nothing is counted or re-registered up front. A dead
  scope (`Env`) goes to a small pool and is handed out again by the next `env_new`; the pool
  is compiled out under AddressSanitizer so a scope freed too early still shows up there.
- **Trigger.** Only at **safe points** (between top-level statements, and between
  statements inside any block — so long loops get collected), and only once
  bytes-allocated-since-last-GC crosses a threshold. The threshold is **half the bytes that
  survived the last collection, and never less than 4 MB**: with a fixed 4 MB a program
  holding a lot of live data paid for a full mark + sweep of all of it every 4 MB, so the
  time grew with the square of the data (`benchmarks/live_heap.sprout`: 7.7 s → 0.2 s).
  Garbage is therefore bounded by half the live heap (or 4 MB). Those bytes include the arrays
  an object owns as they grow (list items, map keys/values/index and key copies, env
  vars), not only the `gc_alloc` headers. Conservative scanning makes these
  safe points sound automatically, because the enclosing frames' live `Value`s are on the
  stack.

## Pages (where small objects live)

An object whose header plus contents is at most 512 bytes - every list, map, scope and task value,
and text up to 495 bytes - is a **slot in a 64 KB page**. All slots of one page have the same size
(32, 48, ... 512 bytes: 31 sizes). Pages are cut from 1 MB blocks that come from plain `malloc` and
are aligned by hand, so a page always starts at a multiple of 64 KB.

- **Making an object** takes a slot from a page of its size: one the last sweep freed, else the next
  never-used one, else a new page (from the pool of empty pages, else from the current block).
- **"Is this word an object?"** - asked for every word of the stack scan and for every pointer the
  mark follows - is answered without a set of all objects: round the word down to 64 KB, look that
  address up in the small table of pages (`gc_ptab`), check the word is exactly where a slot's
  contents start, that the slot was ever handed out, and that it holds an object now.
- **The sweep** walks the pages one after another, in memory order. Dead slots become the page's
  free list; a page with nothing alive goes to a pool that any size may take from.
- **Larger objects** keep the earlier scheme: each is its own `malloc` block on the list `gc_all`,
  with its address in the set `gc_set`.
- **Under AddressSanitizer** every object keeps the earlier scheme (`GC_PAGES 0`): a freed object
  must stay a freed `malloc` block, or the checker could not catch an object collected while still
  in use. In stress mode (`SPROUT_GC_STRESS=1`) the page scheme overwrites a freed slot's contents
  with `0xDD`, so the same mistake shows up there as wrong output.
- **Not done:** empty 1 MB blocks are not handed back to the system, and an empty page can only be
  reused for small objects (not for a large object or for a list's or map's own array).

Measured on the text browser, compiled, 1 MB page: time inside collections 34 ms -> 14 ms (8
collections), the whole run 153 ms -> 107 ms, peak memory 35 MB -> 29 MB.

## Why this is safe, and how we'll prove it

- **Never frees a live object:** a live `Value` is either in a registered container (Env/
  list/map) reachable from a global root, or in a C local whose pointer the conservative
  scan sees. Both are marked.
- **Cycles collected:** the mark bit stops re-traversal; an unreachable cycle is simply
  never marked, so it's swept.
- **Register-resident pointers** (the classic conservative-GC trap): handled by the
  `setjmp` register flush before scanning.
- **Derived pointers** (the other classic trap): the scan accepts an object's own address
  and its header's address. A compiler that kept only some *other* address inside an object
  would still hide it; no supported compiler has been seen to do that, and
  `src/tests/gc_call_frames.sprout` under `SPROUT_GC_STRESS=1` is the tripwire.

**Safety net (shipped now, ahead of the implementation):** an **AddressSanitizer CI job**
(`.github/workflows/ci.yml`) builds with `-fsanitize=address` and runs the whole suite +
examples on every push. With leak detection off (leaks are by-design until the GC lands),
it catches exactly the bugs a GC could introduce — use-after-free, buffer overflow, bad
free. The GC will be developed against it, plus a **stress mode** (collect on *every*
allocation, to flush out any missed root fast) and explicit **cycle tests**
(`make m = {}; set m["self"] = m` and a self-capturing closure).

## Rollout (incremental, each step independently shippable)

1. ✅ **ASan in CI** — the safety net, and a check that today's code is already clean.
2. **Registry only** — route allocations through `gc_alloc`; track, don't collect yet.
   (No behavior change; validates the header/registry plumbing under ASan.)
3. **Mark-sweep at the top-level safe point** with the conservative scan; default trigger
   high. Validate under ASan + stress mode + cycle tests.
4. **Collect inside loops** (block-statement safe points); tune the threshold against
   `benchmarks/`.
5. Ship once ASan is green across many real programs and the stress mode finds nothing.

Until step 3 lands, leaking remains the honest, correct behavior — and the benchmark
table will show the GC's real cost when it arrives.
