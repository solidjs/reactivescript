# S-hold-9 — rows keep a corrected guess until its hold commits

Rules exercised: D-34 (an answer that differs from a shown guess corrects the
graph at once; the screen keeps the guess until its hold commits), AC-4
(refresh), H-11, AC-3. Found by the compiler-vs-interpreter fuzzer
(`ref/fuzz/`, 2026-12-28, seeds 297 and 57): the interpreter kept a plain read
on the guess, but a `for` over the list swapped its rows as soon as the answer
landed, and when the hold committed it could leave rows reading nothing.

## Program

```rx
export default component App() {
  source items = await fetch("list")
  action add(k, id, t) {
    guess items := xs => [...xs, { id: id, t: t }]
    try { await fetch(k) } catch (e) { }
    refresh items
    await fetch("b") catch (e) => 0
  }

  <main>{errored fallback(e) { <p>error</p> } {
    <p>{items.length}</p>
    <ul>{for r in items { <li>{r.id}:{r.t}</li> }}</ul>
  }}</main>
}
```

## Frames

| instant | action                      | frame         |
| ------- | --------------------------- | ------------- |
| 0       | mount                       | ``            |
| 1       | resolve "list" []           | `0`           |
| 2       | handler `add("a", 6, "p")`  | `16:p`        |
| 3       | resolve "a" 0               | `16:p`        |
| 4       | resolve "list" [{ id: 7, t: "x" }] | `16:p` |
| 5       | resolve "b" 0               | `17:x`        |

Instant 4: the re-ask's answer differs from the guess, so the graph moves to
it, but the action is still running: the screen, rows included, keeps the
guess. Instant 5: the action ends and its hold commits with the answer.

## Variant program: two adds, one hold

```rx
export default component App() {
  source items = await fetch("list")
  action add(k, id, t) {
    guess items := xs => [...xs, { id: id, t: t }]
    try { await fetch(k) } catch (e) { }
    refresh items
  }

  <main>{errored fallback(e) { <p>error</p> } {
    <p>{items.length}</p>
    <ul>{for r in items { <li>{r.id}:{r.t}</li> }}</ul>
  }}</main>
}
```

| instant | action                      | frame         |
| ------- | --------------------------- | ------------- |
| 0       | mount                       | ``            |
| 1       | resolve "list" []           | `0`           |
| 2       | handler `add("a", 6, "p")`  | `16:p`        |
| 3       | handler `add("c", 7, "x")`  | `26:p7:x`     |
| 4       | resolve "c" 0               | `26:p7:x`     |
| 5       | resolve "list" []           | `26:p7:x`     |
| 6       | resolve "a" 0               | `26:p7:x`     |
| 7       | resolve "list" [{ id: 1, t: "z" }] | `11:z` |

Both guesses replace the whole list, so the two adds are one hold (H-11). The
second add's re-ask answers at instant 5 while the first is still out: the
rows wait with the rest of the screen until both have ended and the last
answer lands.
