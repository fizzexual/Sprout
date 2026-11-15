# A window to draw in

Sprout can open one window per program and draw in it. Windows only for now: on other systems
`win_available()` answers `no` and every other window builtin raises an error of kind `window`.

```sprout
when not win_available():
    show "no windows here"
    exit(1)

win_open("Hello", 400, 200)
win_clear(16777215)
win_rect(20, 20, 360, 4, 255)
win_text(20, 40, "Hello from Sprout", 0, 24, "b")
win_show()

repeat while yes:
    make e = win_event(1000)
    when e == nothing:
        skip
    when e["kind"] == "close":
        stop
    when e["kind"] == "click":
        win_rect(e["x"] - 3, e["y"] - 3, 6, 6, 16711680)
        win_show()
win_close()
```

## How it works

Every drawing builtin draws on a **canvas**: a picture in memory, as large as the inside of the
window. Nothing appears on the screen until `win_show()` copies the canvas there. Because the
canvas belongs to the program, a window can be opened **hidden** (`win_open(title, w, h, no)`),
drawn on, read back with `win_pixel` and saved with `win_save` - which is how a program that
draws is tested without anybody looking.

Positions and sizes are pixels; `(0, 0)` is the top left corner. A **colour** is one number,
`red * 65536 + green * 256 + blue`, each part 0 to 255 (black is 0, white is 16777215). A
**style** is text made of the letters `b` (bold), `i` (italic), `u` (underlined) and `m`
(fixed-width letters); leave it out for ordinary letters.

On a screen set to 125 % or 150 % the window is still measured in real pixels, so the picture
stays sharp. `win_scale()` says how much larger things should be drawn (1, 1.25, 1.5 ...).

## The builtins

| Builtin | What it does |
|---|---|
| `win_available()` | `yes` when this system can open a window (and the program is not sandboxed) |
| `win_scale()` | 1 on an ordinary screen, 1.5 on one set to 150 % |
| `win_open(title, width, height [, visible])` | opens the window; `visible` is `yes` unless given. One window at a time. The system may give a slightly different size (it has a smallest window): ask `win_size()` |
| `win_close()` | closes it |
| `win_size()` | `[width, height]` of the canvas |
| `win_title(text)` | changes the title |
| `win_clear(colour)` | fills the whole canvas |
| `win_rect(x, y, width, height, colour)` | a filled rectangle; the part outside the canvas is cut off |
| `win_text(x, y, text, colour, size [, style])` | draws text with its top left corner at `(x, y)`; gives the width it drew |
| `win_text_width(text, size [, style])` | how wide that text would be |
| `win_line_height(size [, style])` | how tall a line of that font is |
| `win_ascent(size [, style])` | from the top of a line down to the line the letters stand on |
| `win_pixel(x, y)` | the colour at that place on the canvas, or `nothing` outside it |
| `win_show()` | copies the canvas to the window (and shows the window the first time) |
| `win_event([wait_ms])` | the next event as a map, or `nothing`; waits up to `wait_ms` milliseconds for one |
| `win_send(kind [, a, b])` | puts an event in the queue yourself: `win_send("click", 10, 20)`, `win_send("key", "Down")`, `win_send("scroll", -3)`, `win_send("resize", 500, 400)`, `win_send("close")`. A key the window does not know, or a size outside 1 to 16384, is refused with an error of kind `window` |
| `win_save(path)` | saves the canvas as a BMP picture; `yes` when it worked |
| `clock()` | milliseconds since the program started, with fractions - for timing |

## Events

`win_event` gives one of these maps:

| Event | When |
|---|---|
| `{kind: "close"}` | the close button was pressed. The window stays open until the program calls `win_close()` |
| `{kind: "key", key: "Down"}` | a key went down: `Up` `Down` `Left` `Right` `PageUp` `PageDown` `Home` `End` `Enter` `Escape` `Space` `Backspace` `Tab` `Delete` `F5`, a capital letter or a digit |
| `{kind: "char", text: "a"}` | a character was typed |
| `{kind: "click", x: 10, y: 20}` | the left mouse button went down there |
| `{kind: "scroll", by: -3}` | the wheel turned; negative is towards the user (down the page) |
| `{kind: "resize", width: 500, height: 400}` | the window has a new size. The canvas has it too, with what was drawn kept where it still fits and the new area white |

When nobody reads the events, the newest 128 are kept.

## Limits

- Windows only so far.
- One window per program.
- Text is drawn with the system's Segoe UI and Consolas fonts; a program cannot pick a font yet.
- No pictures from files, no lines other than thin rectangles, no mouse movement or right button.
- While the edge of a window is being dragged the program does not run (the system holds it);
  the old picture stays on show and the program lays out again when the drag ends.
