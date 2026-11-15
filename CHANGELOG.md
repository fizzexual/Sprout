# Changelog

All notable changes to **Sprout**. The format follows
[Keep a Changelog](https://keepachangelog.com/); each heading is the version printed by
`sprout version`. Binaries for each release are on the
[Releases](https://github.com/fizzexual/Sprout/releases) page.

## [Unreleased]

### Added

- **A window to draw in (Windows).** Eighteen new builtins: `win_open(title, width, height)`,
  `win_rect`, `win_text`, `win_text_width`, `win_line_height`, `win_ascent`, `win_clear`, `win_show`,
  `win_event`, `win_send`, `win_pixel`, `win_save`, `win_size`, `win_title`, `win_scale`, `win_close`,
  `win_available`, and `clock()` (milliseconds since the program started). A program draws on a
  canvas in memory and `win_show()` puts it on the screen; events (close, key, char, click,
  scroll, resize) come one at a time as maps. A window can be opened hidden, its pixels read
  back and the picture saved, so a program that draws can be tested with nobody at the screen.
  The system's window libraries are loaded at the first `win_open`, so programs that never
  open a window start as fast as before. On Linux, macOS and the web `win_available()` is `no`
  and the others raise an error of kind `window`. `--sandbox` refuses `win_open` and `win_save`.
  Reference: `docs/window.md`. New test: `src/tests/window.sprout`.
- **`sprout compile` (experimental): tasks to C.** `sprout compile app.sprout -o app.c --runtime
  src/sprout.c` writes C for the top-level tasks it understands; built with a C compiler, the
  result is the interpreter plus native versions of those tasks, run like `sprout`. Tasks it
  does not understand (those using `try`, `match`, `fail`, default inputs or closures) and all
  top-level code stay interpreted, so every program keeps working. `fib(30)`: 210 ms interpreted, 23 ms
  compiled; the text browser on a 1 MB page: 289 ms interpreted, 107 ms compiled (Windows, MSVC). How it works and its
  limits: `docs/compiler-design.md`. New tests: `src/tests/compiled_tasks.sprout`,
  `src/tests/compiled_edge_cases.sprout`.
- `sprout check <file>` parses and loads a program without running it. It reports syntax
  errors and load-time errors (duplicate names, interface checks) and exits 0 when clean, 1
  otherwise. Useful as a fast lint step in CI.
- VS Code extension 0.3.0: live error squiggles while you type (powered by `sprout check`) and
  autocomplete for keywords, builtins and the names defined in the file.

### Changed

- **A map written as a literal with 1 to 8 keys is stored as a record** (Windows, MSVC `/O2`,
  before -> after). `{tag: t, attrs: a, kids: k}` shares its key names with every other map made
  by a literal with the same keys and keeps its values inside the map object: one allocation
  instead of six, about 150 bytes less for three keys. Nothing changes for the program; a record
  that gets a new key or loses one becomes an ordinary map at that moment. Memory:
  `benchmarks/live_heap` 122 MB -> 93 MB (and 169 ms -> 142 ms); the text browser on a 2 MB page
  52 MB -> 46 MB interpreted and 48 MB -> 42 MB compiled. Time on the browser is unchanged. In
  compiled code a read with a constant key (`node["tag"]`) remembers where that key sits in a
  record of that shape. New test: `src/tests/map_records.sprout`.
- **The collector keeps small objects in pages of its own** (Windows, MSVC `/O2`, before -> after).
  A list, map, scope, task value, or text up to 495 bytes is now a slot in a 64 KB page of
  equal-sized slots, instead of its own `malloc` block on one long list with a hash set of every
  object's address beside it. A collection sweeps the pages in memory order and no longer rebuilds
  that set. `fib(30)` interpreted: 326 ms -> 229 ms; `benchmarks/comprehension`: 111 ms -> 71 ms;
  `benchmarks/live_heap`: 243 ms -> 169 ms and 147 MB -> 122 MB; the text browser on a 1 MB page:
  372 ms -> 289 ms and 36 MB -> 32 MB. Larger objects are stored as before. Memory in pages is
  reused by the program but not handed back to the system while it runs. How it works:
  `docs/gc-design.md` ("Pages"). New test: `src/tests/gc_pages.sprout`.
- Text and maps cost less, with no change to what programs do (Windows, MSVC `/O2`; "browser" is the
  text browser on a 1 MB page, interpreted):
  - **`a + b` on two texts builds the result once.** It used to copy each side, join the copies, copy
    the result and free three buffers. `benchmarks/string_concat`: 324 ms -> 187 ms.
  - **`split`, `words` and `lines` make each piece directly**, and a single ASCII character handed out
    by `for each`, `text[i]`, a comprehension or `split(text, "")` is a shared constant, not a new
    object. Text objects are no longer zero-filled before they are written.
  - **`join` and `show` free the text they convert** (one copy per joined item and per shown value
    was never freed).
  - **A builtin is found by number.** A call remembers which builtin it names after the first time;
    before, every call compared the name against up to 97 builtin names.
  - **A map of up to 8 keys has no hash index** and starts with room for 4 entries, not 8: about 144
    bytes in 3 allocations for a small map instead of about 250 in 4. `benchmarks/live_heap` peaks at
    147 MB instead of 182 MB; the browser at 36 MB instead of 43 MB, in 490 ms instead of 571 ms.
  - New tests: `src/tests/text_in_place.sprout`, `src/tests/small_maps.sprout`.
- Speed and memory, with no change to what programs mean (measured on Linux, gcc 12 `-O2`,
  CPU time, before → after, all of the items below together):
  - **The collection threshold follows the live heap** (half of what survived the last
    collection, never under 4 MB) instead of staying at 4 MB. A program holding a lot of live
    data no longer re-marks all of it every 4 MB. New benchmark `benchmarks/live_heap.sprout`
    (200,000 records kept in a list): 7,740 ms → 208 ms.
  - **A collection walks the list of objects once, not three times.** The set the collector
    uses to recognise its own objects is kept up to date as objects are made and refilled with
    the survivors during the sweep, instead of being counted and rebuilt at every collection;
    each object also remembers the size it was allocated with.
  - **A value is 16 bytes instead of 56** (its payload fields share storage). Every list
    item, map value and variable shrinks with it: `comprehension` peaks at 186 MB instead of
    658 MB and runs in 96 ms instead of 225 ms.
  - **A scope keeps its first four variables inside itself**, so a task call allocates once,
    not twice, and dead scopes are reused instead of freed and allocated again.
  - **Text literals are shared, not copied**, each time they are evaluated (text is never
    changed in place, so this is invisible).
  - **A `when` / `otherwise` / `match` / `try` body that makes no variable gets no scope of its
    own** — the rule loops already used. `fib(30)`: 372 ms → 264 ms.
  - Name lookups (variables, tasks, builtins) reject a different first letter before calling
    `strcmp`, and a call looks its task up once instead of twice.
  - **On Windows the interpreter starts as fast as an empty native program.** `urlmon.dll`
    (used only by `get`) is loaded on the first download instead of at every start: an empty
    program takes 10 ms and 5 MB instead of 16 ms and 11 MB (Visual Studio build).
  - New tests: `src/tests/block_scope_elision.sprout`, `src/tests/shared_literals.sprout`.

### Fixed

- A `for each` over a map (and a comprehension over a map) whose body removed keys from that same
  map read key texts that `remove` had already freed, so what it produced depended on leftover
  memory. The loop now stops where the map currently ends: it never hands out a removed key. Keys
  added inside the loop are still not visited. New test: `src/tests/map_loop_remove.sprout`.
- `length(text)`, a negative text position (`text[-1]`) and a text slice read past the end of a text
  that ends in the middle of a UTF-8 character (for example `char(200)`, or a file cut off mid-way).
  They now stop at the end of the text. The answers are the ones the old build gave when the bytes
  behind the text happened to be zero.
- Garbage collector: a call frame could be freed while it was still running, when the
  compiler kept the address of the frame's allocation rather than of the frame itself in a
  register (seen with MSVC `/O2`; the call then failed with "I don't know what 'a' is" or
  crashed). The stack scan now also recognises a pointer to an object's header, and it
  starts below the collector's own frame instead of at one of its locals. New test:
  `src/tests/gc_call_frames.sprout` (run under `SPROUT_GC_STRESS=1` by the asan CI job).
- Garbage collector: memory that lists, maps and environments grow into now counts toward
  the 4 MB collection threshold. Their item, key, value, index and variable arrays grow with
  `realloc`, outside `gc_alloc`, so that memory was invisible to the trigger: a loop building
  big throwaway lists could reach hundreds of MB without one collection. Measured on Linux:
  8 throwaway 1,000,000-item lists peaked at 439,904 kB before and 115,100 kB after. The
  `fib` benchmark peaks at about 7 MB instead of 75 MB and runs in about 0.73 s instead of
  1.39 s. New test: `src/tests/gc_list_growth.sprout`.
- Playground runner (`playground/run.sh`): a resource limit can no longer be skipped
  silently. `ulimit -u 64` never worked (the image's `/bin/sh` is dash, which rejects `-u`, and
  the error was hidden), so it is gone along with `SPROUT_PROCS`. Docker's `--pids-limit` /
  `pids_limit` is the process cap. If the CPU-time or address-space limit can't be applied
  (a bad value, or above a host hard limit), the runner now refuses to run and says why;
  before, the program ran with no limit. The stop message now names the CPU and memory
  limits too, not only the wall clock.
- Web playground (`docker-compose.yml`): the container that runs submissions now has no
  network egress, which the wiki already claimed it had. Before, it sat on Compose's default
  network and could reach any internet host. Now it is attached only to an `internal: true`
  network and publishes no port. A new `edge` service (`playground/edge.py`, a stdlib TCP
  relay, same image) publishes port 8080 and forwards to it and nowhere else. The wiki and
  playground README now describe this setup exactly; `--network none` stays the documented
  flag for the one-container-per-submission model.
- The sandbox probe (`src/tests/sandbox/probe.sprout`) now counts an op as blocked only when
  the error is the sandbox's own refusal. Before, any caught error counted, so a missing
  module made `use` look blocked even with the gate removed. It also now probes `env`, the
  tenth gated builtin it never tested: 12 ops in all, and the docs list `env` too.
- **Garbage collector use-after-free** — values the interpreter held only for the length of one
  call could be freed while that call was still running Sprout code: `sort_by`'s computed keys,
  and the already-evaluated arguments of a method call or a `super` call. A big `sort_by` with
  text keys could come back in the wrong order with no error (the GC reused a freed key's
  memory), and under `SPROUT_GC_STRESS` + AddressSanitizer these crashed. Method and `super`
  calls now bind each argument straight into the call's frame (as named task calls already
  did), and `sort_by` keeps its keys in a collected list. Regression tests:
  `tests/gc_sort_by_keys.sprout`, `tests/gc_method_args.sprout`, `tests/gc_super_args.sprout`.
- `sort_by` no longer writes past the end of its key array when the key task adds items to the
  list being sorted.

## [0.1.22] — Optional types & interfaces

Opt-in type checking that stays out of your way until you want it — plus a review-driven
performance fix and call-stack tracebacks.

### Added
- **Optional type annotations** — `make x: number = 5`, `task f(a: number, b: text):`, and
  `task total() -> number:`. Checked at runtime where you write them, fully dynamic everywhere
  else. Types are `number` / `text` / `list` / `map` / `boolean` / `task` / `nothing` / `any`, or
  any type you defined (a `Dog` satisfies `: Animal`). A mismatch names the input and the value:
  *the input 'name' must be a text, but got a number (42)*.
- **Interfaces** — `interface Speaker:` lists required method names; `type Dog does Speaker:`
  claims to implement it and is checked at load time (every required method must be on the type
  or an ancestor). `is_a(obj, "Speaker")` is true for a type that does the interface.
- **Call-stack tracebacks** — an uncaught error prints the chain of task calls that led to it
  (innermost first), so a failure deep in a call chain is traceable to its source.

### Fixed
- **Performance** — a typo'd-map-key suggestion scan made `map["missing"]` in a loop 12–55×
  slower; it's now O(1) per miss (an adversarial review caught this before release).
- Default parameters and type annotations now also work on **methods**, not just top-level
  tasks and lambdas.

## [0.1.21] — Everyday ergonomics

Small quality-of-life syntax that removes the papercuts beginners hit daily, plus a thorough
diagnostics pass so every error names the exact value that broke.

### Added
- **Negative indexing** — `xs[-1]` is the last item and `text[-1]` the last character, on read
  and on `set xs[-1] = …`. Out-of-range errors teach it (*use 0 to N, or -1 to -M from the end*).
- **Default parameters** — `task greet(name = "world"):` fills in an omitted trailing input, and
  a default may reference an earlier one (`task box(w, h = w):`). Works on lambdas too; arity is
  still enforced (*wants 1 to 3 inputs*).
- **Slice sugar** — `xs[1:3]`, `xs[:2]`, `xs[3:]`, `xs[-2:]`, `xs[:]` take a sub-range (end
  exclusive) of a list or text — UTF-8 aware, negative bounds count from the end.
- **Destructuring** — `make a, b = pair` unpacks a list into several names at once
  (`make lo, hi = sort(xs)[0:2]`); the count must match the list length.

### Changed — detailed, value-aware errors
- Every built-in, operator, and index error now names the exact input, its real type + value,
  and a fix — e.g. `add expected its 1st input to be a list, but got a number (5)`, or
  `position 5 doesn't exist — this list has 2 items (use 0 to 1, or -1 to -2 from the end)`.
- **Typo'd map keys are caught**: `o["cost"]` on a map that has `"cost2"` reports *"I was looking
  for the key "cost", but found "cost2" in this map: {…}. Did you mean "cost2"?"* — while a
  genuinely-absent optional key still reads as `nothing`.
- A `nothing` in a number context now explains itself (usually a missing/misspelled map key or a
  value that was never set), so the cause is obvious instead of surfacing far away.

## [0.1.20] — Usability hardening

A multi-agent "is it usage-ready?" pass (a beginner, an intermediate dev, distribution, error
quality, docs-vs-reality) drove this round of polish.

### Added
- **`format(number, places)`** — a number as text with exactly that many decimal places
  (`format(159.6, 2)` → `"159.60"`), for money and aligned columns.
- `pad_start` / `pad_end` now accept a number (or any value) and show it the way `show` would, so
  you don't have to wrap it in `f"{...}"`.

### Changed — friendlier errors
- **Misspelled keywords now suggest the right one**: `shoe "hi"` → *Did you mean 'show'?*
  (likewise `maek`, `repaet`, …). `x = 5` → *use 'make' to create a variable*. `#` → *Sprout
  comments start with ~*.
- **Method-call syntax on a value redirects to the function**: `xs.length()` → *xs is a list —
  write length(xs)*. A misspelled method suggests the right one (`d.barkk()` → *Did you mean
  'bark'?*), and calling a non-task value explains why.

### Fixed
- `sprout bundle -o name` now produces `name.exe` on Windows (so it launches by name).
- `sprout format` accepts `--write`/`--check` in any position, and **no longer mis-indents a
  top-level comment** to the previous block's depth.
- `sprout remove <name>` reports an error (instead of false success) when the package isn't
  installed.
- The **deep-recursion guard now sizes itself to the real stack**, so a properly clean "nested too
  deeply" error appears on the default Linux/macOS stack too — not only the large Windows build.

## [0.1.19] — No reachable infinity or nan

A follow-up verification pass (a second agent fleet) found the siblings of the v0.1.18 fixes.

### Fixed
- **Arithmetic overflow is a clean error, not a silent `inf`.** `1e308 * 10`, `exp(1000)`, and an
  out-of-range literal like `1e999` produced reachable `inf`/`nan`. `+ - * /`, `exp`, and number
  literals now all check finiteness — completing what the `pow` / `sqrt` / divide-by-zero guards
  already did — so a Sprout number is never silently infinite or nan.
- **`pad_start` / `pad_end` validate the width** (a whole number from 0 to 100,000,000) instead of
  overflowing a 32-bit cast and silently dropping the padding (the same class as the repeat-count fix).

## [0.1.18] — Bug hunt + ergonomics

A multi-agent adversarial bug hunt found and verified 17 issues; this release fixes the impactful
ones (every crash, the one hang, the data-loss, and the wrong-result/consistency bugs) and adds a
batch of stdlib ergonomics.

### Fixed
- **Two crashes are now clean errors.** Deeply nested source (blocks, brackets, or a huge `+`
  chain) raised a stack overflow; the parser and evaluator now bound recursion and report "this is
  nested too deeply." Repeating text/a list by a count ≥ 2³¹ (`"x" * 2147483648`) segfaulted via a
  32-bit overflow; counts are now validated.
- **A regex hang is gone.** `find`/`find_all`/`captures` re-armed the step budget at every search
  position, so a pathological pattern could run for minutes; the budget is now shared across the
  whole search (it's bounded like `matches` always was).
- **`stop`/`skip` no longer leak out of a called task.** A `stop`/`skip` inside a lambda used to
  break/continue the *caller's* loop; loop control is now saved and restored across a call.
- **`remember` of a deeply nested value no longer wipes the store.** An off-by-one between the JSON
  writer's and reader's depth caps made the file fail to re-parse, dropping every key; the reader
  now allows for it, and a corrupt store is backed up to `sprout.data.json.bak` instead of lost.
- **`round` is correct.** `round(0.49999999999999994)` returned 1 (a `floor(x+0.5)` double-rounding
  bug) — now 0; `round(x, places)` returned `nan` for huge place counts — now a no-op.
- **`pow` guards its domain** like `sqrt`/division do: `pow(-4, 0.5)` and `pow(0, -2)` now raise a
  clean, catchable `math` error instead of silently producing `nan`/`inf`.
- **`char(0)` is rejected** (Sprout text can't hold a zero byte) instead of producing an
  unrepresentable string that broke `length`/`code`.
- **Map keys that aren't bare words now print quoted** (`{"[1]": …}`), so a stringified key from
  `group_by` no longer masquerades as a list.
- **`sprout add`** rejects a source/name containing spaces up front (the manifest is
  space-separated, so such a package could never be restored by `sprout install`).

### Added
- `1_000_000` — underscores as digit separators in number literals.
- `round(x, places)` — round to a number of decimal places.
- `clamp(x, low, high)` and `sign(x)`.
- `pad_start` / `pad_end` — pad text to a width with an optional fill character.
- `exit([code])` — end the program with an exit code.

## [0.1.17] — Capability hardening (the "9/10" pass)

A dogfooding pass that built real programs across every axis, then closed the gaps it found.

### Added
- **`super`** — a method can call the parent type's version: `give super.area() + extra`. Resolves
  from the type the method is defined on, so it walks up exactly one level (chained `super` works).
- **Regex alternation and capture groups** — `cat|dog`, `gr(a|e)y`, `(ab)+`, and a new
  **`captures(text, pattern)`** that returns `[whole, group1, group2, …]` for extraction. The
  matcher is now a continuation-passing tree walker; the step budget still bounds backtracking.
- **`code(char)` / `char(number)`** — convert between a character and its byte value (`code("A")` →
  65, `char(65)` → `"A"`).
- **`is_number(text)`** — yes/no without converting (pairs with the existing `number(...) or else …`).
- **List concatenation and repetition with `+` / `*`** — `[1, 2] + [3, 4]`, `[0] * 5`, and
  `"=" * 40`; maps merge with `+` (right side wins on shared keys).

### Changed
- **Whole numbers print in full** instead of scientific notation (`100000000000000000000`, not
  `1e+20`), and fractions show the shortest decimal that round-trips — so `0.1 + 0.2` tells the
  truth (`0.30000000000000004`), matching Java/JavaScript. (Numbers are still IEEE-754 doubles.)

## [0.1.16] — Package manager

### Added
- **`sprout add <source>`** — install a library from a local path, an `https://` URL, or a
  `github:user/repo` shorthand. It lands in `sprout_packages/<name>.sprout`, where `use <name>`
  finds it, and is recorded in a `sprout.packages` manifest.
- **`sprout install`** — fetch every library listed in `sprout.packages`, so a project can be
  shared and restored without committing its dependencies.
- **`sprout remove <name>`** — uninstall a library and drop it from the manifest.

## [0.1.15] — Code formatter

### Added
- **`sprout format`** — a `gofmt`-style code formatter. Re-indents to 4 spaces per block level,
  trims trailing whitespace, collapses blank runs, and ends the file with one newline. It's
  structure- and comment-preserving, idempotent, and prints to stdout by default (`--write`
  edits in place, `--check` is a CI gate). `sprout fmt` is a shorthand.

## [0.1.14] — Standalone executables

### Added
- **`sprout bundle <file>`** — package a program into a single native executable that runs on
  its own, with no interpreter or source file needed.

## [0.1.13] — Collection power tools

### Added
- `group_by`, `min_by` / `max_by`, `partition`, and `chunk` — higher-order data tools alongside
  `map` / `filter` / `reduce` / `sort_by`.

## [0.1.12] — Date & time

### Added
- A moment is a number (Unix seconds): `time`, `time_parts`, `time_make`, `time_format`, and
  the duration helpers `days` / `hours` / `minutes`.

## [0.1.11] — Operator overloading

### Added
- A `type` can define `plus` / `minus` / `multiply` / `divide` / `modulo`, `equals`, `compare`,
  and `text`, so `+ - * / == <` and `show` work on your own types.

## [0.1.10] — Regular expressions

### Added
- A from-scratch regex engine: `matches`, `find`, `find_all` — character classes, the `\d \w \s`
  shorthands, anchors, and greedy quantifiers `* + ? {n,m}`.

## [0.1.9] — Standard-library essentials

### Added
- Math `sin` / `cos` / `tan` / `exp` / `log` / `pi`; `args()` for command-line arguments;
  `env()` for environment variables.

## [0.1.8] — Inheritance

### Added
- `type Dog from Animal:` — single inheritance with virtual dispatch, and `is_a()` (instanceof).

## [0.1.7] — Classes & objects

### Added
- The **`type`** keyword: classes with fields and methods, construction, field access, and
  polymorphism.

## [0.1.6] — A general-purpose language

### Removed
- The `serve()` HTTP server and the store website demo. Sprout is a general-purpose software
  language, not a web framework. (The HTTP *client* `get`, plus `json` and `explore`, stayed.)

## [0.1.3] – [0.1.5]

### Added
- String garbage collection, performance work, and (briefly) a native HTTP server — see the
  Git history for the details.

## [0.1.0] — The freeze ❄️

### Added
- The frozen core of the language: values (numbers, text, yes/no, nothing, lists, maps), `make`
  / `set` / `show`, `when` / `repeat` / `for each`, `task`s with lambdas and closures, pattern
  matching (`match` / `is`), error handling (`try` / `caught` / `fail`), modules, a conservative
  mark-sweep garbage collector, built-in testing (`test` / `expect`), and persistence
  (`remember` / `recall`).

[0.1.20]: https://github.com/fizzexual/Sprout/releases/tag/v0.1.20
[0.1.19]: https://github.com/fizzexual/Sprout/releases/tag/v0.1.19
[0.1.18]: https://github.com/fizzexual/Sprout/releases/tag/v0.1.18
[0.1.17]: https://github.com/fizzexual/Sprout/releases/tag/v0.1.17
[0.1.16]: https://github.com/fizzexual/Sprout/releases/tag/v0.1.16
[0.1.15]: https://github.com/fizzexual/Sprout/releases/tag/v0.1.15
[0.1.14]: https://github.com/fizzexual/Sprout/releases/tag/v0.1.14
[0.1.13]: https://github.com/fizzexual/Sprout/releases/tag/v0.1.13
[0.1.12]: https://github.com/fizzexual/Sprout/releases/tag/v0.1.12
[0.1.11]: https://github.com/fizzexual/Sprout/releases/tag/v0.1.11
[0.1.10]: https://github.com/fizzexual/Sprout/releases/tag/v0.1.10
[0.1.9]: https://github.com/fizzexual/Sprout/releases/tag/v0.1.9
[0.1.8]: https://github.com/fizzexual/Sprout/releases/tag/v0.1.8
[0.1.7]: https://github.com/fizzexual/Sprout/releases/tag/v0.1.7
[0.1.6]: https://github.com/fizzexual/Sprout/releases/tag/v0.1.6
[0.1.0]: https://github.com/fizzexual/Sprout/releases/tag/v0.1.0
