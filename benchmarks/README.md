# Sprout benchmarks

A small, reproducible performance suite. Run it with:

```
bash benchmarks/run.sh            # uses src/sprout.exe
bash benchmarks/run.sh /path/to/sprout
```

Times are wall-clock per program (including ~process startup) — meant for **relative
comparison and catching regressions**, not absolute scores.

## Baseline (Windows, `-O2` build, **with the v0.1.0 GC**)

| Benchmark | Work | Time | Read |
| --- | --- | --- | --- |
| `sort` | sort 100,000 numbers | ~55 ms | **fast** — C `qsort`, O(n log n) |
| `map_insert` | 20,000 distinct keys | ~55 ms | **fast** — O(1) hash lookup *(v0.0.30; was ~780 ms)* |
| `list_build` | 500,000 `add`s | ~90 ms | **fast** — amortized O(1) push *(v0.1.4: ~160 → ~90 ms)* |
| `comprehension` | build + sum 1,000,000 items | ~400 ms | fine |
| `string_concat` | 30,000 `+=` appends | ~340 ms | ⚠️ **O(n²)** |
| `loop` | 5,000,000 iterations | ~165 ms | **fast** *(v0.1.4: a make-free loop body skips its per-turn scope; was ~800 ms — ~5×)* |
| `fib` | naive `fib(30)` (~2.7M calls) | ~1790 ms | per-call frame allocation dominates *(v0.1.4: ~1960 → ~1790, param names borrowed not copied)* |
| `live_heap` | 200,000 records kept alive, then read | see below | a large **live** heap — what a parser or a document tree does |

### Unreleased — speed stage 1 (Linux, gcc 12 `-O2`, CPU time and peak memory, before → after)

The table above is the Windows `-O2` baseline and has not been re-measured. These rows were
measured on one machine with the interpreter built from the commit before the change and
from the change itself:

| Benchmark | Before | After |
| --- | --- | --- |
| `fib` | 372 ms / 7 MB | 264 ms / 9 MB |
| `loop` | 74 ms / 6 MB | 62 ms / 6 MB |
| `list_build` | 36 ms / 29 MB | 23 ms / 10 MB |
| `comprehension` | 225 ms / 658 MB | 96 ms / 186 MB |
| `sort` | 5 ms / 9 MB | 5 ms / 6 MB |
| `map_insert` | 4 ms / 7 MB | 5 ms / 6 MB |
| `string_concat` | 43 ms / 7 MB | 34 ms / 7 MB |
| `live_heap` | 7,740 ms / 306 MB | 208 ms / 187 MB |

(Each cell is the best of 7 runs, the two builds run alternately; rows under about 10 ms are
within the noise of process start-up.)

What changed: the collection threshold follows the live heap; a collection walks the object
list once instead of three times; a value is 16 bytes instead of 56; a scope keeps its first
four variables inside itself and dead scopes are reused; text literals are shared instead of
copied; a block that makes no variable gets no scope; name lookups check the first letter
before `strcmp`. Details in `CHANGELOG.md` and `docs/gc-design.md`. `string_concat` is still
O(n²) and `fib` still makes one scope per call — both remain open.

**The v0.1.0 GC's cost.** Adding the garbage collector slowed the allocation- and
call-heavy benchmarks (`fib` ~1.3 s → ~2.0 s, `loop` ~0.44 s → ~0.8 s, `list_build`
~0.13 s → ~0.16 s) and left the rest unchanged. That's the standard GC trade — the
language no longer leaks (a loop that used to leak gigabytes now runs in bounded memory),
in exchange for some time on hot paths.

**The v0.1.4 win — pay only for the scopes you use.** Two allocations the tree-walker was
making for nothing:

- A `repeat` loop allocated a fresh environment *every turn* to scope the body's `make`s —
  even when the body has none. Now a make-free body runs straight in the parent scope, so a
  tight loop allocates nothing per turn. **`loop`: ~800 → ~165 ms (~5×)**, and `list_build`
  (a `repeat` of `add`s) ~160 → ~90 ms. Closures, nested `make`s, and `stop`/`skip` behave
  exactly as before — an empty scope is invisible, so eliding it changes nothing.
- Every variable definition copied its *name* with `strdup`, including a recursive call
  binding its parameters on every call. But those names are permanent AST text, so there's
  nothing to copy — the environment borrows them now. Lighter GC pressure everywhere;
  `fib` ~1960 → ~1790 ms (the rest is the per-call frame, inherent to a tree-walker).

Both are pure internal speedups — identical semantics, validated by the full suite + the
examples under `SPROUT_GC_STRESS=1` and AddressSanitizer.

## What this tells us

**The core is fast enough for a tree-walking interpreter.** Recursion, loops, list
growth, sorting, maps, and comprehensions all scale linearly and run at sensible speeds.

Measuring found two O(n²) hot spots. Both are *optimization* targets, not new features:

1. ✅ **Maps — FIXED in v0.0.30.** Maps used a linear key scan (O(n²) to build a large
   one — 20k keys ≈ 0.8 s). Now there's a hash index behind the existing `SMap`: lookups
   are O(1) average, with **identical semantics** (insertion-order iteration preserved,
   `remove`-then-re-add still goes to the back). 20k inserts: **780 ms → 57 ms**; 100k:
   roughly 18 s → 0.11 s.
2. ✅ **Per-turn loop scopes — FIXED in v0.1.4.** A `repeat` loop allocated a fresh
   environment every turn even when the body made no variables; now it elides that scope.
   **`loop`: ~800 ms → ~165 ms (~5×).** Same for the per-definition name copy. (Details
   above.)
3. ⏳ **String building copies the whole string on every `+=`** — still O(n²). The fix is
   a string builder / rope, or batching a chain of `+`. Lower priority (strings are
   usually small, and you can already `join(list, "")` to build in O(n)).
4. ⏳ **Per-call frame allocation** dominates `fib`. Closing it means an arena or a
   slot-based local model — a deeper change I'd weigh carefully against the tree-walker's
   simplicity, not a quick win.

None of these change what programs *mean* — they're internal speedups, driven by data and
tracked here so a future change can show its win in this same table.

## Why there's no bytecode VM (I measured it)

The obvious "make an interpreter faster" move is to compile to bytecode and run a VM loop
instead of walking the AST. I built one — a full stack VM for the numeric/variable/control-
flow core, reusing the same `Value`/`Env`/arithmetic/GC so it computed identically (verified
against the tree-walker) — and **it was not faster** (`loop`: ~180 ms on both). The reason
is that Sprout's cost lives in the *operations* — variable lookup, arithmetic, and (for
recursion) per-call environment allocation — not in AST dispatch, which is what a VM
replaces. A VM only pays off once it *also* changes those operations: slot-based locals (no
name lookup) and a call model that avoids allocating a frame per call. That's a much larger
change that fights the conservative GC, breaks the friendly "did you mean?" errors (which
read the live environment), and roughly doubles the interpreter — the opposite of "one small
C file you can trust." So the VM didn't ship. The honest levers remain the ones above:
better variable access and per-call allocation, done in the one engine, only if a real
program proves they're worth the complexity.
