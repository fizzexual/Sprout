# The compiler (experimental)

`sprout compile` turns the top-level tasks of a program into C. It is a first stage: it makes
task calls and the code inside tasks much faster, and leaves everything else to the interpreter.

```
sprout compile app.sprout -o app.c --runtime path/to/src/sprout.c
cc -O2 -o app app.c -lm            (MSVC: cl /O2 app.c)
./app run app.sprout
```

The C file includes the interpreter's source, so the program it builds **is** the interpreter plus
native versions of the tasks. It is used exactly like `sprout`, on the same `.sprout` files. Several
programs can be given to one `sprout compile` call; every file they `use` is compiled too.

## What is compiled, what is not

- Compiled: a top-level task whose body is made of `make`, `set`, `show`, `when` / `orwhen` /
  `otherwise`, `repeat ... times`, `repeat while`, `for each`, `give`, `stop`, `skip`, index
  assignment and plain expression statements.
- Kept interpreted: a task that uses `try`, `match`, `fail`, a `public make`, a `make` that unpacks a
  list, an input with a default value, or that creates a task value (a closure needs the
  interpreter's scopes). Top-level code and type methods are always interpreted. `sprout compile`
  prints each such task with the reason.
- Inside a compiled task, an expression the compiler does not emit (a slice, `a to b`, a
  comprehension, `obj.field`, a method call, creating an object) is evaluated by the interpreter on
  the spot, with the task's variables copied into a scope.
- A program that can switch `learn` mode on is not compiled at all: learn mode narrates every step.

## Why the result is the same as the interpreter's

- The rules that work on values are single C functions that both sides call: `binary_vals`
  (operators), `index_vals`, `indexset_vals`, `call_builtin_vals`, `call_task_vals`, `check_type`.
  Compiled code only decides in place the cases whose answer cannot differ (two numbers added,
  subtracted, multiplied or compared).
- A call is found the way `eval` finds it (a variable holding a task, a type, a task of this file, a
  builtin). Whatever is not a plain task or builtin - a type, a wrong number of inputs, a name that
  is not a task - is given back to the interpreter before any input is evaluated, so the error text
  and the output printed before it are the interpreter's.
- Variables are resolved when compiling, with the interpreter's scope rule: a block that directly
  contains a `make` has its own scope each time it runs; a name is bound from its `make` onward.
- Native code is bound to a loaded file only if the hash of that file's syntax tree equals the hash
  taken when it was compiled. A file edited since then runs interpreted.

## Memory

A compiled task keeps its variables (`L[...]`) and intermediate values (`T[...]`) in arrays on the C
stack. Their address is stored in a global, so the C compiler must keep them in memory across calls,
and the collector's conservative stack scan finds them. No scope object is allocated per call.

Generated code hands values to helper functions by address, never by value. A C compiler keeps a
hidden stack copy of every by-value struct at every call site, and MSVC does not reuse those slots:
with by-value calls a native frame grew by about 185 bytes per statement, and a large task that
calls itself ran out of stack before the interpreter did.

## Records

A map literal with 1 to 8 keys is a record at run time, compiled or interpreted: its key names are
one shared list per distinct set of keys (`MapShape`) and its values live inside the map object
(`map_new_shaped` in `src/sprout.c`). Compiled code builds a record with one call and stores each
value straight into its place. A read with a constant key, `node["tag"]`, keeps two words per
place in the program: the shape it last saw and the key's position in it. When the next map has
that shape the read is one comparison and one load; otherwise it searches once and remembers the
new shape. A map that is not a record (built key by key, an object, more than 8 keys, or a record
that gained or lost a key) always takes the search.

## How it is checked

`src/tests/compiled_tasks.sprout` uses every compiled construct, including the errors raised inside
compiled tasks; `src/tests/compiled_edge_cases.sprout` holds the cases an independent review found. The check is a comparison: every test file is run interpreted and compiled and must
print the same and exit the same, in normal mode and with `SPROUT_GC_STRESS=1`.

## Numbers (Windows, MSVC /O2; the interpreter is the baseline)

| Program | Interpreted | Compiled |
|---|---|---|
| `benchmarks/fib.sprout` (fib(30)) | 210 ms | 23 ms |
| fib(35), CPU time | 2,438 ms | 156 ms |
| text browser, 1 MB page | 289 ms | 107 ms |
| text browser, 2 MB page | 592 ms | 211 ms |

Call-heavy code gains about 9-16x. The browser gains about 2.7x: a compiled call to a builtin skips
the search for a variable, type or task of that name, and what is left is mostly memory work
(allocation and collection). The Rust twin of the browser needs 15 ms and 8 MB for the 1 MB page (Sprout compiled: 107 ms, 29 MB).

## Not done yet

- Top-level code, `try`, `match`, `fail`, default inputs and closures are not compiled.
- Values are still dynamic (no number types); every page node is still a map.
- The built program still reads the `.sprout` files at start; it is not a standalone executable.
- Users need a C compiler.
- An expression handed to the interpreter (a slice, `obj.field`, a method call, ...) costs more than
  it does interpreted, because the task's variables are copied into a scope first: a loop that only
  slices is about 1.3x slower with 10 variables in sight and 3.4x slower with 240.
- The limit of 6,000 nested calls is the same compiled and interpreted. The second guard, against
  running out of C stack ("this is nested too deeply"), depends on how much stack each side uses, so
  a program near that guard can pass one way and stop the other (deeply nested expressions use more
  stack interpreted).
- A module edited after compiling runs interpreted. If the edit adds `learn`, every task runs
  interpreted from the moment that module loads.
