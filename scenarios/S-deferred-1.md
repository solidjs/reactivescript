# S-deferred-1 — a deferred value shows its last answer to a reader made later, and a re-ask of it is quiet

Rules exercised: V-16 (declared lag), H-1 (a reader created later is never pending), AC-4 (refresh), R-9, E-3.
Found while reviewing PR #178 (2026-12-31): the interpreter held a click that opened a reader of a lagging
deferred value until the new answer came, and called a refreshed deferred source pending. Compiled and oracle
agree with Solid on both.

## Program

```rx
export default component App() {
  source n := 1
  source open := false
  temperature = await fetch("t" + n)
  deferred chartReading = temperature
  action next() { n := 2 }
  action show() { open := true }
  errored fallback(e) { <p>error</p> } {
    loading fallback { <p>loading</p> } {
      <p>{temperature}</p>
      {if open { <i>chart {chartReading}</i> }}
    }
  }
}
```

## Frames

| instant | action            | frame          |
| ------- | ----------------- | -------------- |
| 0       | mount             | `loading`      |
| 1       | resolve "t1" 10   | `10`           |
| 2       | handler `next()`  | `10`           |
| 3       | handler `show()`  | `10chart 10`   |
| 4       | resolve "t2" 20   | `20chart 20`   |

Instant 2: `temperature` asks a new question, so its reader holds the change. Instant 3: the chart is opened
while that question is out. `chartReading` is deferred, so it keeps its last answer and carries no hold: the
new reader shows it at once (H-1), and the click is not tied to the held change. The interpreter used to keep
the chart closed until instant 4.

## Variant program: a deferred question re-asked by an action

```rx
export default component App() {
  deferred r = await fetch("t1")
  action again() { refresh r }
  errored fallback(e) { <p>error</p> } {
    loading fallback { <p>loading</p> } {
      <p>{r} {pending? r ? "busy" : "idle"}</p>
    }
  }
}
```

| instant | action             | frame      |
| ------- | ------------------ | ---------- |
| 0       | mount              | `loading`  |
| 1       | resolve "t1" 10    | `10 idle`  |
| 2       | handler `again()`  | `10 idle`  |
| 3       | resolve "t1" 11    | `11 idle`  |

A refresh re-asks the same question (AC-4), which is quiet: `pending? r` stays false while it is out.
The interpreter used to treat the re-ask as the lag a new question causes and say `busy`.

## Variant program: a deferred question refreshed while it lags, and asked again after a refresh

```rx
export default component App() {
  source n := 1
  deferred r = await fetch("t" + n)
  action next() { n := n + 1 }
  action again() { refresh r }
  errored fallback(e) { <p>error</p> } { <p>{n}:{r} {pending? r ? "busy" : "idle"}</p> }
}
```

| instant | action | frame |
| - | - | - |
| 0 | mount | `` |
| 1 | resolve "t1" 10 | `1:10 idle` |
| 2 | handler `next()` | `2:10 busy` |
| 3 | handler `again()` | `2:10 busy` |
| 4 | resolve "t2" 20 | `2:20 idle` |
| 5 | handler `again()` | `2:20 idle` |
| 6 | handler `next()` | `3:20 busy` |
| 7 | resolve "t3" 30 | `3:30 idle` |

Instant 3: a refresh during a real lag starts no lag of its own but ends none either: the new question is
still out, so `pending? r` stays true. Instant 6: after a refresh, a new input is a new question again, so
`r` lags and is pending.

## Variant program: a deferred answer landed into a hold, then asked again

```rx
export default component App() {
  source n := 1
  source k := 0
  source open := false
  slow = await fetch("s" + n)
  deferred r = await fetch("t" + n + k)
  action next() { n := 2 }
  action bump() { k := 1 }
  action show() { open := true }
  errored fallback(e) { <p>error</p> } { <p>{n}:{slow} {r}{if open { <i>chart {r}</i> }}</p> }
}
```

| instant | action | frame |
| - | - | - |
| 0 | mount | `` |
| 1 | resolve "s1" "a" | `` |
| 2 | resolve "t10" 10 | `1:a 10` |
| 3 | handler `next()` | `1:a 10` |
| 4 | resolve "t20" 20 | `1:a 10` |
| 5 | handler `bump()` | `1:a 10` |
| 6 | handler `show()` | `1:a 10chart 10` |
| 7 | resolve "s2" "b" | `2:b 20chart 20` |
| 8 | resolve "t21" 21 | `2:b 21chart 21` |

Instant 4: `r`'s new answer lands into the hold that `slow`'s question keeps open, so the screen keeps `10`.
Instant 5: an unrelated write asks `r` again; while it lags, its last answer is still held, so readers keep
the committed `10` (D-40). Instant 6: a reader made now shows that committed answer too, at once (H-1).
