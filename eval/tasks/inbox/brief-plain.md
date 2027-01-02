# Shared inbox

Build a mail app on one screen: the folders, the threads of the open folder, and the thread being read. Threads can be
searched, marked read or unread, and archived, one at a time or many at once, and the last change can be undone.

The mailbox is shared: new mail arrives, and other people work on the same threads, while the app is open.

This is production code: it ships to real users on real networks. Build it the way you would for that.

## The API (`src/api.js`, given; do not change it)

```ts
type Folder = "inbox" | "archive";
type Row = { id: number; from: string; subject: string; at: number; unread: boolean; folder: Folder };
```

Reading:

- `fetchThreads(folder: Folder): Promise<Row[]>`: every thread in the folder, newest first (highest `at`; no two are
  the same). May reject with an `Error`.
- `fetchCounts(): Promise<{ inbox: number; archive: number }>`: how many unread threads each folder has. May reject with
  an `Error`.
- `searchThreads(q: string): Promise<Row[]>`: the threads of both folders whose sender or subject matches `q`, newest
  first. May reject with an `Error`.
- `fetchThread(id: number): Promise<Row & { messages: { id: number; from: string; text: string }[] }>`: one thread with
  its messages, oldest first. May reject with an `Error`.

Changing:

- `setUnread(ids: number[], unread: boolean): Promise<{ ids: number[] }>`: marks the threads unread or read.
- `moveThreads(ids: number[], folder: Folder): Promise<{ ids: number[] }>`: moves the threads to a folder. Their `at`
  doesn't change.

Each may reject with an `Error` (the server declined), and then none of its threads changed. The server handles changes
in the order they were sent. Their answers can arrive in any order.

Watching:

- `watchMailbox(onChange: () => void): () => void`: calls `onChange` each time something in the mailbox changed on the
  server other than through this app: new mail, or someone else's change. It doesn't say what changed. It returns a
  function that stops watching.

## What the app must do

Elements the tests look for carry these `data-testid`s. Text in quotes must appear exactly as written.

### One mailbox

The same thread can show in several places at once: a folder's list and its unread count, the search results, and the
open thread. These hold for all of them:

1. **They agree.** A thread has the same unread mark and the same folder everywhere it shows, and a folder's
   unread count is the number of unread rows in its list when that list is on screen. The one exception is while the app
   is bringing in changes from the server, or when that failed: the places may differ for as long as the element `status`
   says so, with the word `updating` or the message in 6.
2. **Changes show straight away**, in every place the thread shows, and stay on screen until the server answers them,
   whatever else arrives meanwhile.
3. **A declined change goes back** in every place, and `change-error` shows `change error: <message>`. Once a later
   change is accepted, the error is gone. If the later change is declined, its error shows instead. Until the later
   change is answered, the old error may stay or go.
4. **Changes that overlap may settle one by one or together.** When several changes are waiting for the server, what
   came of each (kept, or taken back with its error) may show as it is answered, or all at once when the last of them
   is.
5. **The app keeps up with the server.** After `onChange`, what is on screen is brought up to date without the user doing
   anything. What was on screen stays there until the newer version is ready; it isn't replaced by `loading`. While
   changes are waiting for the server, the newer version may wait for them.
6. If bringing it up to date fails, what was on screen stays, and `status` shows `can't update: <message>` with a button
   `retry-update` that tries again. The message is gone once an update succeeds.

### Folders

Two buttons, `folder-inbox` and `folder-archive`, reading `Inbox (<n>)` and `Archive (<n>)`, where `<n>` is the folder's
number of unread threads as shown, changes still waiting for the server included. Until the counts have loaded they read
`Inbox` and `Archive`. If the counts fail to load, `status` shows it as in 6 above, and the list keeps working. The app opens on the inbox. Clicking a folder opens it and empties the search.

### The list

1. `threads` shows the open folder's threads, one row per thread, newest first, `data-testid="row"`, reading
   `<from> · <subject>`, with `● ` in front while the thread is unread (`● Ann · Budget for May`). A folder with no
   threads reads `nothing here`.
2. The first time, while it loads: `loading`. When the other folder is opened, either show that at once, or keep the
   previous list whole until the new one is ready, with the word `loading` in `threads` meanwhile. If it fails:
   `error: <message>` and a button `retry` that asks again. After it is clicked, `threads` shows `loading`; the error may
   stay beside it until the new answer.
3. A thread that is moved leaves the list of the folder it was in and shows in the list of the folder it went to, in its
   place by `at`.

### Searching

1. A text input, `search`. While it holds text, `threads` shows the results of `searchThreads` for it in place of the
   folder's list. Each row ends with ` · in <folder>` (`● Ann · Budget for May · in inbox`).
2. A line, `results-for`, reads `results for "<q>"`, where `<q>` is the query the rows on screen answer. While newer
   results are on their way, the rows on screen stay and `searching…` shows beside them. With no matches: `nothing here`.
   If a search fails: `error: <message>` and `retry`, as for a folder.
3. A result that is moved or marked stays in the results, and its row follows.
4. Emptying the input shows the open folder's list again.

### Changing many at once

1. Each row has a checkbox, `check`, next to its `row` element. `selected` reads `<n> selected`, where `<n>` is the
   number of checked rows on screen.
2. Four buttons act on the checked rows on screen: `mark-read`, `mark-unread`, `archive` and `to-inbox`. Each makes one
   call with the ids of those rows that it would change, in the order they are on screen: `archive` only threads in the
   inbox, `mark-read` only unread ones, and so on. A button that would change nothing is disabled.
3. Clicking one unchecks every row. Opening a folder or changing the search does too. A row that leaves the list is no
   longer checked if it comes back.

### Undo

1. After one of those four buttons, `last-change` reads `<n> marked read`, `<n> marked unread`, `<n> archived` or
   `<n> moved to inbox`, with a button `undo`. It always describes the latest such change.
2. Clicking `undo` puts those threads back as they were before that change, with one call, and `last-change` goes away.
   It works straight away, even before the server has answered the change.
3. If the change itself is declined, it goes back as any declined change does, and its `last-change` goes away.

### The open thread

1. Clicking a `row` opens its thread. `thread` shows `select a thread` while nothing is open. An open thread stays open
   when a folder is opened or the search changes.
2. `thread` shows the thread's subject, `in <folder>` (`in inbox`), and its messages from `fetchThread`, one element per
   message, `data-testid="message"`, reading `<from>: <text>`.
   - The first time, while it loads: `loading thread`. When another thread is opened, either show that at once, or keep
     the previous thread whole until the new one is ready, with the word `loading` in `thread` meanwhile.
   - If it fails: `thread error: <message>` and a button `retry-thread`. The lists keep working.
3. **Opening an unread thread marks it read**, with `setUnread([id], false)`. This isn't a change for `last-change`.
4. A button `keep-unread` marks the open thread unread and closes it (`select a thread`).
5. A button `archive-open`, shown while the thread is in the inbox, archives it and closes it, and counts as an
   `archive` of one thread for `last-change`. If the server declines, the thread goes back, and stays closed.
6. Mail that arrives in the open thread shows as its last message once the app has it. If the thread is unread on the
   server by then, it stays unread: only opening a thread marks it read.
