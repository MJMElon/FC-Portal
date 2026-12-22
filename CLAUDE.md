# Working on the MJM Nursery phone apps

This repository is one half of a system. **The notes that matter live in the
other half — `mjm-ai-system/CLAUDE.md`** — and they apply here too. Read them
first; the most important one is that any change needing something run in the
database is not finished until the person has been handed the SQL to run,
because this environment cannot reach Supabase and never will.

What is specific to this repository:

- **Two front doors, one build.** `/` is the 555 FC Portal, signed in with a
  Supabase account. `/#/worker` is the 555 Worker Portal, entered with the PIN
  on a worker's row of the payroll register. A worker is `anon` and cannot read
  any table directly — everything goes through the `worker_*` database
  functions, which check the token and the boundary before answering. That is
  the whole security model.
- **`/` asks which portal first.** Somebody not signed in sees
  `PortalChooser` (Field Conductor or Worker); FC shows `AuthScreen` on the
  same address, Worker goes to `/#/worker` and its PIN cover. Both logins
  carry a way back, and all three covers carry an EN | BM switch
  (`CoverLang`, the same `mjm.lang` TopNav sets). A reset link or a signed-in account the gate refused
  skips the question (both are FC answers); after login nothing changed.
  `FrontDoor` in `App.jsx`, `tests/the_front_door_asks_which_portal.cjs`.
- **The entry HTML is `app.html`, not `index.html`.** CI builds and commits the
  output back to the repository root, so the root `index.html` IS build output
  and the source must live under a different name or the build overwrites its
  own input. Dev server: open `/app.html`.
- **Offline is not a mode, it is the path.** Records go into an outbox
  (`src/lib/outbox.js`) and are sent from there, so the same code runs with a
  bar of signal or none. There is no separate offline branch to be in the wrong
  one of.
- **`public/sw.js` is a runtime-caching service worker, network-first for
  HTML.** It replaced a self-destruct worker whose job was to undo an earlier
  PRECACHING one that served a stale app shell — a real production incident.
  Offline entry was then asked for on purpose (a Field Conductor loses signal
  for hours and must still open the portal), and network-first HTML is what
  makes that safe to have again: with signal the live deploy always wins, and
  the cache only answers when the network itself fails. That property is
  load-bearing — do not flip it to cache-first, that is how the incident
  happened. app.html's recovery code still removes workers and caches when
  the app fails to mount, so a misbehaving worker cleans itself up.
- Rules shared with the office repository carry a comment saying so in both
  copies. Change one, change the other.

## A seal that will not read is keyed by hand, through the SAME door

A sticker gets wet, creased or printed short, and the conductor is standing
at the lorry with it in his hand. There were two ways on: wave it until the
battery goes, or leave the order short — and a count that is short for a
reason nobody wrote down is the one the office cannot settle later. So the
scan log carries an **Add** button.

**The whole risk in adding a keyboard is that it becomes a SECOND WRITER.**
A path of its own would skip the guards the camera goes through, and the one
it would skip is exactly the one that catches a typed mistake: `sealVerdict`,
which refuses a number that is not on this consent. `600` fat-fingered out of
`0035190` is caught there. So the dialog hands its seal to `recordScan` — the
same function the camera and the Bluetooth gun hand theirs to — and opens no
insert of its own.

Two things differ for a typed seal, and only two:

- **The debounce is skipped** (`opts.typed`). It exists because a camera
  reads one barcode ten times a second; a person pressing Add has done one
  deliberate thing, and swallowing it would be silence where the answer
  matters most — including the "duplicate" a second press should hear.
- **`recordScan` RETURNS its verdict** (`{ ok, key, vars }`), so the dialog
  prints the very sentence the toast prints. The toast is behind the dialog
  at that moment, and two wordings for one outcome is how they drift apart.
  The camera and the wedge ignore the return, as they always have.

Three smaller things, each a way this goes wrong:

- **It is a dialog, never `prompt()`.** A prompt is dismissed out of habit,
  and a cancel that looks like a save is the one shape of wrong this screen
  must not have. The test forbids `prompt(` in the file — after stripping
  comments, because this file explains in prose why it is not one.
- **It stays OPEN after each seal.** The reason a sticker is unreadable — a
  wet roll, a bad print run — is usually true of the next one too, and
  reopening per seal is the work done twice. The box clears on a seal that
  went in and KEEPS a refused one, because a refusal is usually a typo and
  retyping seven digits to fix one of them is how the second typo happens.
- **The wedge listener already lets a real `<input>` keep its keystrokes**,
  so typing is never swallowed and Enter reaches the form. A gun fired while
  the dialog is open simply fills the box.

The scan log itself is unchanged and still **read-only** — nothing added can
be edited or removed, by design, and `fcportal_scan_records` has no delete
anywhere in the app.

`tests/a_seal_that_will_not_read_is_keyed.cjs` lifts the real `recordScan`
out of the shipped file and drives it beside the real `store.js` and
`sealRanges.js`.

## Work that was done and nobody signed for it

Two gaps, one shape, and both were invisible BY CONSTRUCTION — which is why
neither was ever noticed on the day it happened:

- **A delivery order whose loading gang was never ticked.** Skipping "Who
  Loaded This DO" writes *nothing*: `saveDOWorkers` is never called, and
  `do/data.js` says in as many words that such a DO "reads identically to
  one nobody has looked at yet". The only difference between a DO somebody
  answered and one somebody walked past is an empty column nothing was
  looking at.
- **A transplanted plot whose four jobs were never recorded.** You found
  one by opening the sheet and looking.

Both are somebody's pay. `VerificationBoard` raises them on the dashboard,
**last** — after both boards and both rows of module tiles. It sat between
the collections and the maintenance status at first, on the theory that this
was the order of the morning; the office asked for it moved to the end
instead, so a prompt does not sit ahead of the day's own tools.

Three things in it:

- **`src/components/verify/pending.js` holds both rules and nothing else.**
  Pure and outside the card so the test drives the REAL ones. `doNeedsWorkers`
  treats `null`, `{}` and `{UNN1: []}` alike — all three name nobody, and
  `cleanPicks` can leave the second — and asks the shared `isCancelledDO`
  rather than a copy of it. That rule is EXACT: `'Cancelled'` with the
  capital, or `[CANCELLED]` in the remark. The first draft of the test used
  a lowercase status and was right to fail.
- **One card at a time, and the stepper CLAMPS.** Same choice the
  maintenance week stepper made: the last card rolling round to the first
  reads as a list that has started again, and somebody working down a deck
  of nine loses their place. It is also clamped against a list that SHRANK —
  answering the DO you are looking at takes it off the list underneath you.
- **It hides when there is nothing outstanding**, which the office asked
  for and is right for a prompt: a card reading "nothing to do" every day is
  a card nobody reads on the day it says something else.

**The loading list starts at a DATE, not a rolling window.** A rolling 92
days opened on **332 delivery orders** — nearly all from before anybody was
ticking loaders at all, so 332 questions that were never going to be
answered sitting on top of the handful that would. A wall gets scrolled
past; it is not a list anybody works down. `LOADING_WORKERS_FROM` is
`2026-10-01`, the month the step started being done, and it is a fixed date
for the same reason `TRANSPLANT_FLOW_FROM` is: records made before a rule
existed and records made after it have to meet somewhere, and the 1st of a
month is that somewhere.

**A DO answered has to LEAVE the list, and the only honest way to know is to
ask again.** `openWorkerTick` takes an `after` callback and it is the wrong
tool here: `closeWorkerTick` runs it on BOTH routes, so a DO somebody
skipped a second time would vanish exactly like one they filled in — card
gone, work still owed, which is the fault this board exists to stop. So the
popup CLOSING re-reads the delivery orders. One query, only on close, and it
cannot be wrong in either direction.

**The transplanting card does not name the missing jobs.** It did, and four
of them spelt in full — *"Lining & Arranging Polybag 15" × 18""* among them
— wrapped to three lines and turned the card into a paragraph, with the plot
(which is what somebody is actually looking for) carrying the least weight
on it. Which jobs are missing is the first thing the sheet says anyway, one
tap away.

**A DO NUMBER IS NOT A THING ANYBODY RECOGNISES.** The card and the popup
both opened on `03682` and little else, and the question being asked —
which gang carried this — cannot be answered from a reference. Both now
name the CUSTOMER, the PLOT and the QUANTITY, off the same two rules in
`do/data.js` so the card and the popup cannot drift: the popup lists the
DO line by line (plot, and its nursery where the two differ) with the DO
own `total_qty` under them, falling back to the sum of the lines only
where it has none — a total worked out here that disagreed with the row
this popup was opened from would be the worse answer.

**The customer is NOT `customer_name`.** This portal writes it into the
REMARK — `EntryModal`s payload is `remark: al.customer_name` and names no
customer column at all — so reading the column fell through to the AL
number on every DO the FC Portal has ever issued, which is what the office
was looking at: `C2A729` where a name belongs. `customerOfDO` asks for the
column, then the remark, then the AL number, in that order, and the AL
number stays last because a DO with nothing else on it still has to say
which order it came off.

**Colours are written out, never built from a variable.** Tailwind scans the
source, so `` `border-${tone}-200` `` is a class that is never generated and
a border that never appears. `TONE` is the explicit map; the test forbids
the interpolated form.

**BOTH HALVES ARE SCOPED NOW, and the day it was asked for is the day the
note above predicted.** Transplanting reads only the conductor own
nurseries (`allowedNurseries(permissions, 'maintenance')`, matched through
`nurseryKey`), the same scoping the Maintenance module uses — and open to
everything for a login nobody has configured, because access fails open.
The loading half was NOT scoped: it showed every DO missing its gang,
whatever nursery, which is what the DO module beside it has always done —
nothing under `src/modules/do/` calls `allowedNurseries`. This file said
that scoping one and not the other would read as a bug later, and it did:
the office opened the board as BNN, found a DO for **N12** sitting beside
their own B2, and asked for it in one line — *"BNN acc 只看到 BNN 的 plot,
UNN1 只看到 UNN1 的 plot"*.

`doIsMine` in `verify/pending.js` is the rule, written exactly as the note
above said it would have to be:

- **The test is ANY of its plots is mine, never EVERY.** A DO carries
  `plot_1`..`plot_5` and one load really can be drawn from two nurseries;
  asking that all of them are mine drops a DO half of which is my own work,
  and nobody would ever name the gang for it. Both nurseries keep it.
- **A DO whose plots cannot be PLACED goes on showing** — no plots on it,
  or not one of them in Seedling Stock. A card that vanishes off every
  board with nothing saying where it went is the fault this board exists to
  stop, and it would be the Who Loaded step being skipped again, invisible
  to the system this time as well as to the person.
- **It is the DO page's own list** (`allowedNurseries(permissions, 'do')`),
  not maintenance's — two doors, and the office may narrow one and not the
  other. Empty or absent is every nursery.
- **It is applied in `loadPendingDOs`, not in the card**, because that one
  read feeds the dock badge as well. Narrowing the cards alone would badge
  the icon with a number nobody could find anything behind.

**WHAT IT COSTS, and it is what `another_nursery_can_load_the_do.cjs` is
entirely about: where the seedlings were is not who carried them.** A BNN
DO is regularly loaded by a UNN 1 gang, and the UNN 1 conductor no longer
sees it. There is no better rule available — this board lists exactly the
DOs whose `worked_by_by_nursery` is still EMPTY, so the one field that
would say who loaded it is the answer nobody has given yet, and the plots
are all there is. The work is not lost: it sits on the BNN board, and that
popup opens every other nursery by hand underneath its own, which is what
it was built for.

Section 1b of `tests/nobody_signed_for_this_work.cjs` holds it, and lifts
the REAL `plotsOfDO` (through `itemsFromRecord`) and the real `nurseryKey`
rather than restating either — a second reader of those five plot columns
is how the scope comes to disagree with what the card prints. **The
harness brace-scanner had to learn one thing to do it:** a body opens
after the PARAMETER LIST, not at the first `{` on the line, because
`itemsFromRecord(d, plotMap = {})` has a default that matches first and
hands back half a signature.

### A transplant flows in only once the office has VERIFIED it

*"transplanting的要等我verify才可以进去"*. `loadTransplantingSince` keeps a
Transplanted row only when it is signed off on the batch report Tab 3: the
whole tab (`operation_batch_verifications`, stage `transplanting`) or that
plot row (a `Row_Verification` log `transplanting::<plot>|...`, matched on
the part before the first pipe, as `_losLineSigned` in the office
`operation_reports.html` does: change one, change the other). It is asked
per BATCH, so an unsigned second delivery waits while the first shows. The
board, the dock badge and the Transplanting sheet all read through it. A
sign-off list that cannot be read gates nothing (fail open).
`tests/a_transplant_waits_for_verify.cjs`.

#### ...EXCEPT THE THREE PAID BY THE BAG, which the office can SEND across

That rule is right about the TRANSPLANTING job, which is what the drone count
is for. It is wrong about the other three: the office own Piece Rate table
prices Blanket Spraying, Lining and Polybag Filling per **Bag** and only
Transplanting per **Seedling**, and the bags are filled and lined before
anybody counts anything. The crew has to be paid that month.

So the gate is **signed OR sent**. `loadTransplantSends` reads
`nops_transplant_sends` (the office ticks the jobs across on Worker Activity →
Transplanting → **+ Add plot**), and a plot with a live send reaches this
board carrying `onlyJobs` — **exactly what was sent, whatever that is.**

**THE OFFICE SENDS BY HAND AND ONLY BY HAND.** It shipped with a second door
that read their batch report — a plot whose Tab 3 card was keyed and unsigned,
listed by itself, offering these three at the card own figure — and they
cancelled it in three words, *"直接取消入口A"*. They are right for a reason
this board should know: **the bags are filled and lined BEFORE the
transplant**, so a Tab 3 figure does not exist in the month the prep crew has
to be paid. What it means here is that **`onlyJobs` must never be narrowed to
the three**: the office picks the plot and ticks whichever of the FOUR were
done, there being no card and no signature on the way, so the sent keys are
the answer and the only answer. `mjm-ai-system/CLAUDE.md` has the rest, the
"号码变了 / Follow it" warning that went with that door included.

Six things in it, and four are rules this file already has:

- **A SEND REPLACES THE SIGNATURE AND NOTHING ELSE.** The row still has to be
  one of this conductor plots, still dated inside the window, still carrying a
  quantity. `cur.signed` is asked of EVERY row, because a plot can have one
  batch signed and the next not, and any signed row makes the plot an ordinary
  one offering all four jobs as it always has.
- **THE FIGURE IS THE OFFICE OWN** (`owedForJob` prefers `row.sent[job]`),
  because that is the bag count they ticked across — not the same question as
  how many seedlings the ledger says arrived, and on a plot that took none it
  is the only figure there is. Asked in `owedForJob` rather than in the sheet,
  so the card, the form and the saved record cannot quote three numbers.
- **"3/4" ON A PLOT ASKED THREE QUESTIONS READS AS UNFINISHED FOR EVER**, so
  `jobsOf(r)` is the denominator and `TRANSPLANT_JOBS.length` is no longer
  assumed anywhere in the plot list.
- **A PLOT WITH A SEND AND NO LEDGER ROW STILL APPEARS.** The loop is over the
  ledger, so the case this whole change started from — bags filled and lined,
  no seedling ever — would be on no board at all, which is the fault this
  board exists to stop. Scoped exactly as a ledger row is, unplaceable plots
  included. **That is the plot the office ADDS BY HAND** (Worker Activity →
  Transplanting → + Add plot), and two things about such a send are what the
  board rests on: it offers **whichever of the FOUR** they ticked, there being
  no Tab 3 card and no signature on the way, so `onlyJobs` is read off the
  sent keys and never narrowed to the three; and it carries **NO BATCH**,
  because nobody knows yet which batch will go in — *"就算有苗 我们也不知道会
  出哪一个batch的苗"*. The second is not a gap: a record saved against a
  batchless send is itself batchless, `missingJobs` reads that as covering
  every batch, and `sentGap` compares the send against the RECORDS rather than
  against the ledger — so when seedlings finally do arrive, the three are
  already recorded and **only transplanting is owed**, which is the office own
  next sentence and needed nothing built.
- **A SENT JOB WHOSE FIGURE MOVED IS OWED AGAIN, FOR THE DIFFERENCE**
  (`sentGap` in `missingJobs`, and `owedForJob` answers the gap rather than
  the whole figure). One rule covers both halves of the office split: on
  lining and blanket spray the office writes the correction itself, so the two
  totals then agree and the job is NOT owed; on polybag filling it writes
  nothing — *"手填的送回给FC 填 他自己决定扣谁"* — so the gap stands and the job
  comes back to him.
- **A JOB THE OFFICE HAS ALREADY PAID IS SHOWN AND CANNOT BE OPENED.** The
  office: *"如果上个月已经出的薪水 FC那边的那个工种也会出现 不过是灰色的 说明
  已经出过 不可以edit 只是给他知道而已"*. `paidAlready` is `checked_at`, which
  is the office agreeing the figure and is what the claim pays — so opening it
  would take back an agreement somebody has settled, and a trigger would clear
  the tick underneath with nothing on this screen saying so. It stays on the
  list, because a job that simply vanished is a job the next crew does twice.
  **Said ON the row and not only in a `title`**: a phone has no pointer, so a
  hover nobody can reach is a rule nobody is told. The OFFICE can still
  correct it, which is the other half of the same rule.

**Nothing to run on the phone side**; the table is
`mjm-ai-system/shared/RUN_ME_transplant_sends.sql` and it **ships with this**.
An unreadable or absent table answers an EMPTY map, never null and never a
throw — here the new thing is what is being added, so failing open is adding
nothing and the board behaves exactly as it did before.

**Three lifted-reader tests had to learn the new read**
(`a_transplant_waits_for_verify`, `a_second_delivery_is_not_added_to_the_first`,
`a_plot_on_no_list_is_not_invisible`): they lift `loadTransplantingSince` into
a VM and stub its dependencies, so a new one it calls is a `ReferenceError`
that takes the file down. They lift the real `loadTransplantSends` now rather
than stubbing it, and their `fetchAllRows` answers for the sends table by
name. **And one check in the second of them was pinned to the exact spelling
of the `doneOf` line** and went red over a change it was never about — the
trap this file already names; it asks the rule now.
`mjm-ai-system/tests/three_jobs_go_ahead_of_the_verify.cjs` holds both halves.

### A plot SEEDLING STOCK cannot place was on nobody's board at all

The office counted their own cards and said it: *"我的 pending verification
还是只有 B2 B3 没有 B11"*. The ledger had put seedlings into that plot and
none of its four jobs was recorded, so the board owed it a card.

**It could never have drawn one.** `loadPendingTransplants` builds `names`
from `shared_plots` filtered to the conductor's own nurseries, and
`loadTransplantingSince` then drops every ledger row whose plot is not in
that list — one line, `if (!allowed.has(k)) return;`. For ANOTHER
nursery's plot that is exactly right. For a plot on **no nursery list at
all** it is catastrophic, because then there is no conductor anywhere
whose list it is in: it is raised on no board, nobody is ever asked to
record its lining, its polybag filling, its blanket spray or its
transplanting, and **that is four crews' pay that no screen in the system
mentions.** Same shape as "A plot the salary claim does not know pays
nobody", one door along — and this board had already decided the question
for its OTHER half and written the answer down: *a card that vanishes off
every board with nothing saying where it went is the fault this board
exists to stop.*

So `loadTransplantingSince` takes a third argument, `knownPlots` — every
plot Seedling Stock lists ANYWHERE — and that is the only thing that can
tell the two cases apart. Four things in it:

- **Without it the function is exactly what it was.** Nothing else calls
  it with three arguments, and section 1 of the test asserts the old
  behaviour is untouched.
- **Another nursery's plot is still not mine.** It is on the list, just
  not on this conductor's — raising it here would undo the scoping the
  office asked for in the same week. Section 3 holds that half.
- **The unplaceable plot is MARKED, not quietly folded in.** The card
  reads *"On no nursery list"* where the nursery goes, rather than a blank
  that looks like a plot nobody got round to naming.
- **It opens no sheet.** `TransplantSheet` loads and saves BY NURSERY, so
  a sheet opened with none would file the crew — somebody's pay — under no
  nursery at all. The card raises the plot, which is the whole point of
  it, and says the one thing that fixes it: add the plot in Seedling
  Stock. The moment somebody does, it becomes an ordinary card on that
  nursery's board.
- **The date floor still applies.** It is a plot the board forgot, not a
  plot the board exempts.

`tests/a_plot_on_no_list_is_not_invisible.cjs` lifts the REAL reader out of
the shipped file — the whole fault was one line of filtering inside it, so
a restatement would have proved nothing — and stubs only the ledger read.
Two of its checks fail on the previous code.

**And `shared/CHECK_no_transplanting_recorded.sql` in the office repo is
the other half of this**: its *"ledger, plot not in Seedling Stock"* rows
name every arrival this was happening to, and its *"Seedling Stock says"*
rows print what each nursery's list actually holds. The board now raises
the plot; that check says why it was unplaceable.

### A SECOND delivery into a finished plot is four more crews, and it was invisible

The office counted their own cards and B11 was not among them. It had taken
**135 more seedlings on 24 Oct, after its four jobs were recorded on 29
Sep** — a new filling, a new lining, a new planting and a new spray, four
crews owed their pay, and no screen in the system mentioned it.

`missingJobs` asked whether the PLOT had a record of each job, in any month,
ever since `TRANSPLANT_FLOW_FROM`. So a plot that took another delivery
after its four were recorded counted as finished and dropped off the board
for good. The office settled what it should do in one line: the new
seedlings **要再做一次**.

**IT CANNOT BE DONE BY DATE, and that was the whole of the decision.** The
obvious rule — an arrival newer than the newest record — looks right and is
wrong here, because the office answered the question it turns on: filling
and lining are sometimes done BEFORE the seedlings arrive and sometimes
after, **两种都有**. A record older than an arrival therefore proves
nothing, and a date test would leave exactly those plots on the board for
ever.

**So it is the BATCH, which both sides already carry** — the ledger row
names the batches that have arrived, the record names the batches it was
recorded for. A job is owed again when the ledger names a batch that no
record of that job mentions. B11: ledger `269, 271`, record `269`.

Three things in it, and the second is the one that would have broken it:

- **The records DO carry batches**, which was checked before the rule was
  written rather than assumed — `saveTransplantRecord` writes `batch_name:
  rec.batch || null`, so a blank is possible.
  `shared/CHECK_why_a_plot_is_not_on_the_board.sql` in the office repo is
  what answered it, printing both sides job by job.
- **They are compared as SETS, never as strings.** U4's record reads `260,
  267, 259` against a ledger of `259, 260, 267`; N15's reads `271, 270`
  against `270, 271`. A string comparison calls all three different and
  puts three correct plots back on the board for ever, which is the wall
  this list exists not to be. Matched on letters and digits, like every
  other key in this system.
- **A record with NO batch on it covers everything.** Raising a plot for
  ever over a record nobody can tie to a delivery is worse than the fault,
  so that case keeps the old behaviour — and so does a caller that passes
  no batches at all, which is every caller before this rule existed.

**The card names the batch in its ordinary line** (`135 · 271`) and says
NOTHING ELSE. It carried a second line — *"New batch not recorded: 271"* —
and the office took it off in one sentence: *"干嘛要有那一行小字 … 他就和
B3 一样啊 同样 plot 不一样日期种"*. They are right, and the reason that line
existed had already gone: it was there because the sheet opened with all
four jobs ticked green for the earlier batch, so the card had to explain
why it was raising a plot that looked finished. **The sheet says it where
it belongs now** — the ticks go back to TO DO and each job names the batch
it owes — so the card was giving the same answer twice, in the place with
the least room for it, and dressing the ordinary case as an exception.

Section 2b of `tests/nobody_signed_for_this_work.cjs` is the office's own
six plots, letter for letter, including the three whose batch lists are the
same set in a different order.

#### And the second delivery is NOT ADDED TO THE FIRST

The rule above raised B11 correctly and then offered the wrong figure: the
card read **`3303 · 269, 271`**, which is September's 3,168 and October's
135 added together. That number is not a label — `saveTransplantRecord`
writes it into `source_qty`, and the salary claim divides `source_qty`
among the crew. **Four crews would have been paid for moving 3,303
seedlings when 135 arrived**, and September's 3,168 would have been paid a
second time. The office: *"之前3168记录了就记录了 这次的135 不要combine
起来"*.

**`loadTransplantingSince` keeps each delivery apart** (`byBatch`), and the
figure shown wherever a job is OWED is the figure of the batches
outstanding **on that job** (`owedQty`, `owedForJob`). `qty` is untouched
and is still every arrival since the floor — which is exactly right for the
ordinary plot, where nothing is recorded and every batch is owed, so
nothing moves for it.

Five things, and three of them are a crew's pay:

- **IT IS ASKED PER JOB, never per plot.** The four are not recorded
  together: the lining can be done for the new delivery while the spray
  still owes both. `owedForJob(row, records, key)` filters the records to
  that job and answers with the batches and the figure.
- **`owedBatches` answers `[]` for two OPPOSITE things** — nothing recorded
  at all, and everything already covered — and the first version read them
  as one, so a finished job offered every batch again. The record list is
  what tells them apart (`fresh`).
- **A JOB THAT OWES A NEW BATCH OPENS A BLANK FORM.** It opened on the
  September record, which made October's 135 a CORRECTION of it: the save
  passes `id` and would have overwritten September's crew. The prior record
  is shown as a line above the ticks instead (`tp.priorBatch`), which is
  what it is — what was recorded before, for another delivery.
- **TWO DELIVERIES CANNOT SHARE ONE MONTH ON ONE JOB**, because the unique
  key is `(plot, work_type, schedule_month)` and an upsert would replace the
  first crew with the second, silently. It is REFUSED, naming the record in
  the way (`tp.monthTaken`); dating the work in the month it was done is the
  answer, and the date box is there for it. **Widening that key is owed**
  the day a second delivery's jobs are genuinely done in the same month as
  the first — it is a schema change and the app's conflict target, so both
  move together.
- **The tick and the count follow the same rule.** A job owed again wears
  TO DO rather than the green ✓ it had for the old batch, and the plot list
  counts `missingJobs` rather than "has any record at all" — it read 4/4
  ALL DONE while the board beside it was raising the plot.

`staleQty` compares a record against **the batches that record is for**, not
against the plot's total, or every record on a two-delivery plot reads as a
figure the report has moved.

`tests/a_second_delivery_is_not_added_to_the_first.cjs` drives B11's own
3,168 and 135 through the shipped reader and the shipped rules.

### A job NOBODY DID is an answer, and the batch rule is what made it urgent

A blanket spray is not always needed — the grass does not always come — so
a plot can genuinely never have one, and there was no way to say so. The
plot therefore owed four jobs for ever: its card could never be cleared and
sat under every plot with work actually owing. The rule above is what made
it pressing rather than untidy: **once a second delivery owes the four jobs
again, a job that is never done comes back on every arrival.** The office
asked for it in one line: *"要有option是没有做"*.

**It is a RECORD and never a deletion**, the same choice the admin-closed
plot and the rejected signup made: an ordinary
`nops_transplant_field_records` row carrying the day, the plot, the job, the
batches it is about and who said so, with an **EMPTY CREW** — which is what
keeps it off every claim line BY CONSTRUCTION rather than by a rule
somebody has to remember, since `transplantFieldLines` has always dropped a
row with no crew. It goes through the one door everything else goes
through, and it can be reversed.

**THE ANSWER IS ABOUT THE BATCHES, NOT THE PLOT FOR EVER.** That falls out
of `missingJobs` and was not a second decision: the record carries the
ledger's batches like any other, so the job is answered for those and a new
delivery asks again — the grass may well come for the next lot. Nobody had
to choose a level; the batch rule above had already chosen it.

**The decision is a COLUMN** (`not_done`,
`shared/RUN_ME_transplant_not_done.sql`). The remark is free text the
office edits, and a decision that can be undone by somebody tidying a
sentence is not a record of anything — the rejected signup's reasoning
exactly. And every office screen reads a crew of nobody as a crew somebody
FORGOT, so without the column the sheet would say *"names nobody, go and
add who did the work"* about a job nobody is ever going to do.

Four things in it:

- **The flag is sent only by code that knows about it.** `rec.notDone` left
  undefined omits the key, so every caller from before this writes exactly
  the row it always wrote and a database without the column goes on
  working. Passing it FALSE is how a not-done record becomes a real one, so
  that has to be sent as well — a row left flagged would show the names and
  pay nobody.
- **A missing column REFUSES rather than failing open.** Dropping the flag
  and writing anyway would store a record naming nobody, which is the one
  shape this must not have; the job staying unrecorded is the truth, and
  the message names the file to run. Asked BEFORE `missingTable`, which
  matches "schema cache" and would otherwise swallow it — PostgREST words
  both refusals that way.
- **It does not wear the tick.** A green ✓ against a spray that never
  happened is the screen saying the work was done, and TO DO is wrong too
  because somebody has answered. It is its own state, in slate, and a plot
  carrying one reads **ANSWERED** rather than ALL DONE.
- **It is a dialog, never `confirm()`.** What has to be read is three
  lines — which plot, which job, that it can be undone — and no prompt asks
  for a reason: the remark box above is where one goes, and a prompt
  dismissed out of habit is a cancel that looks like a save.

`tests/a_job_that_was_not_done_is_an_answer.cjs` drives the real writer and
the real board rule, the schema-cache trap included.

### Transplanting left the Maintenance module, and what that costs

The four transplanting jobs were never planned by the month's schedule —
the operation report decides which plots they apply to, by having
transplanted into them — so they sat in Maintenance as a button beside four
jobs they had nothing to do with. The office asked for them out, and the
board's right-hand half is now the only door: it raises a plot while any of
its four jobs is unrecorded and opens **the same `TransplantSheet`**, not a
rebuild of it.

**The cost was weighed and accepted.** The section hides itself when nothing
is outstanding, so a nursery-month with every job recorded has NO door until
the next plot is transplanted. That matters because a transplanting record
is a crew, and `TransplantSheet.jsx` spells out why: *"the plot's quantity is
divided among the people ticked here and that is what each of them is
paid."* Correcting a name is correcting somebody's month.

It is softened by the sheet being the whole sheet: whenever the section is
up, every plot of that nursery-month is one tap away, recorded or not. The
dead zone is only a nursery-month that is completely clear.

**And the office cannot fix one either — check before relying on it.** The
only writer of a CREW on `nops_transplant_field_records` in either
repository is this sheet. The office reads those rows on Worker Record →
Transplanting and writes **one column pair** on them, `checked_at` /
`checked_by` — its agreement, which is what sends a row to the salary claim
(`mjm-ai-system/CLAUDE.md` has the rule). It writes nothing else: not the
crew, not the quantity, not the day. `npayroll_script.js` reads the rows and
prices the agreed ones; the Work Maintenance screen edits
`nops_maint_payroll`, which is a different table.

**A correction made here CLEARS that agreement**, and a database trigger
does it rather than either screen — three things write this table and a rule
living in one of them is a rule the other two do not obey. So a crew put
right after the office ticked the row comes off the claim until somebody
ticks it again, which is the point: the figure moved. Nothing in this app has
to know, and nothing in this app may be relied on to do it. `shared/RUN_ME_move_transplant_month.sql` is a paste-in repair, not a
screen. The day somebody needs to correct a crew in a fully-recorded month,
the answer is to put a door back — a module tile is the cheap one.

`tests/nobody_signed_for_this_work.cjs` holds all of it, and checks the
button, the sheet and the state behind them are all gone from Maintenance —
a half-removal that leaves the import is the kind that comes back.

## A WORKER'S BOUNDARY CARRIES THE PLOT'S REPLANT, and the boundary is not the gate

The office, and the second half is the whole of why it matters: *"如果worker
做工的那天某plot-R有在 要show出来 … 月头 没有B3-R 结果15号那天B3-R出现 所以
worker那边要live update B3-R 出现 如果有做B3-R就按B3-R 如果两边都有做 B3 和
B3-R都要按 是为了避免可能B3已经没有苗了 要cull了 但是B3-R没出现 他们就会按B3
结果B3的balance其实是要被cull的"*.

**A -R PLOT IS MADE MID-MONTH**, by a 3rd-culling transfer landing on ground
that was not a plot the day before — so a boundary keyed on the 1st cannot
possibly name it, and the office would have to re-key every bounded worker
the morning one appears. **`plotKey` KEEPS THE DASH**, deliberately, because
B3 and B3-R are two plots with two balances; so `B3` and `B3-R` are two keys
and the replant was silently outside the boundary for ever. The cost is the
office's own sentence: the replant is where the seedlings now are, the parent
is the ground about to be culled, and a worker handed only the parent records
their morning against a balance on its way out.

**THE BOUNDARY ON THIS PHONE IS NOT THE GATE, and that is the thing to know
before changing anything here.** `worker_plots()` in the database is — the
list is what it returns, and `worker_submit_maint` refuses a save against
anything it does not, raising 42501. So `workerPlotFilter` widening and the
SQL not would show the plot and then refuse the save **after the walk**, and
the SQL widening and this not would filter it off the list the database had
already allowed. `shared/RUN_ME_worker_boundary_carries_the_replant.sql` in
the office repository is the other half and **ships with this one**.

**`isReplantPlot` AND `replantParent` LIVE IN `plotBatches.js`**, not in
`palms/data.js` where the first of them used to be: that file imports
nothing, where `palms/data.js` pulls in supabase, so it is the only place a
plot-name rule can live without dragging a module in behind it. **ONE REGEX
ANSWERS BOTH QUESTIONS** — whether a plot is a replant, and whose — because a
second copy of that shape is a second thing to get wrong. `palms/data.js`
re-exports **the same function object** through a real `import`, never
`export … from`, which would publish the name without binding it in the
module and `plotsOf()` calls it.

Three things in the rule:

- **IT TRAVELS ONE WAY ONLY** — parent to replant, never back. A boundary
  naming B3-R does NOT open B3: the office put that worker on the replant,
  and the parent is other seedlings and somebody else's morning. The widening
  is safe in the direction it goes because the replant IS the parent's own
  ground, moved.
- **`replantParent` ANSWERS IN `plotKey` SPELLING**, which is the one thing a
  caller cannot check for itself: every caller compares against keys, and a
  parent worked out in one spelling and compared in another matches nothing
  while looking exactly as though it should.
- **A bare `-R` has no parent and so widens nothing**, although
  `isReplantPlot` does call it a replant (its head matches empty). The
  implication that has to hold is one-way — anything with a parent is a plot
  PALMS also calls a replant — and the test asserts that direction rather
  than the equivalence, which would force a change to the shipped PALMS rule
  and move which plots that module hides.

**TWO THINGS OUTSIDE THIS CODE have to be true before B3-R reaches a worker**,
and neither is a bug when it is not: `shared_plots` must carry the B3-R row
(added in Seedling Stock → System Settings → Add Plot, the one door), and the
office must press **Save Schedule** — `seedReplantRounds` writes a DRAFT and
does not publish. Without either there is no B3-R task for anybody to tick.

`tests/a_boundary_carries_the_replant.cjs` is 33 checks and **7 fail on the
previous code**, the headline one in the office's own terms. It **lifts
`workerPlotFilter` out of the shipped file** — that module imports supabase
and the outbox, and stubbing a dozen modules to reach one pure function is a
thicker fixture than the function — and its section 4 reads the office SQL,
so a release that ships one half fails here.

### AND THE BOUNDARY WAS NOT WHAT STOPPED THEM: there was no ROW to tick

The office read the above and answered **不对**, with their own month and the
four answers a worker has to be able to give:

> *"我是worker 1.11.2026那天tick的schedule没有B3-R, 但是我15.11.2026 要做B3,
> 那时候B3-R有苗:
> 1. 如果我要做B3-R而已，B3不做了，因为要cull了，所以我可以按B3-R
> 2. 如果我还是只做B3不做B3-R,也可以只选B3
> 3. 两个都做可以两个都选
> 4. 两个都选的话 FC需要approve两次for each"*

**THEY ARE RIGHT, AND THE BOUNDARY WAS THE WRONG LAYER.** It is still owed —
without it the save is refused at the database after the walk — but it opened
a door into a room with nothing in it. **THIS LIST IS THE OFFICE SCHEDULE**:
`periodTasks` is `mergeWeekTasks(schedule, week)` and nothing else, so a plot
the office could not name on the 1st — because the 3rd-culling transfer had
not made it yet — has no row on the 15th whatever the database would now
accept. Points **1, 3 and 4 were impossible**, and 2 was the only one that
ever worked.

**IT WAS PROVED BEFORE IT WAS FIXED**, by driving the shipped `periodTasks`
over the office's own November: `week 3 offers ["B3 manuring","B3 weeding","B3
interrow"]`, **B3-R rows: 0**.

**SO A REPLANT TAKES ITS PARENT'S ROWS FOR THE WEEK**, which is the rule the
office side already follows (`seedReplantRounds`): the work was planned for
that ground, and the replant IS that ground's seedlings moved.

Four things in it:

- **IT IS A CHOICE ON THE PARENT'S ROW, never a row of its own** — see the
  sub-section below, which is the office taking the first answer back the day
  they saw it. Points 1 to 4 are given by the row's chips at the moment the
  work is recorded, and one press writes **a record per plot ticked**, each
  verified on its own id.
- **THE PARENT'S TICK DECIDES, never the parent's seedlings.** Point 1 is a
  parent with nothing left standing — *B3不做了 因为要cull了* — so a rule
  that asked the parent for stock would refuse the very case they opened
  with.
- **SOMETHING HAS TO BE STANDING IN THE REPLANT**, which is their own
  condition (*那时候B3-R有苗*) and is **already in the phone's hand**:
  `worker_plot_batches` answers `qty > 0` and is joined to `worker_plots`,
  which carries the replant because the boundary does. Nothing new is read
  and nothing is guessed — but `WorkerTasks.jsx` had never ASKED for it
  (only the FC's `MaintenanceModule` did), so that read is the one line of
  plumbing this needed.
- **A ROW THE OFFICE HAS SINCE KEYED IS NOT OFFERED TWICE.** The moment they
  press Save Schedule the replant is on the schedule properly, and this
  stands aside rather than drawing a second B3-R beside it.

**POINT 4 NEEDED NOTHING, which was checked rather than assumed.**
`setVerified(id, who)` writes `.eq('id', id)` and the Verify Hub's `visible`
is a flat per-RECORD list placed by its PLOT — so B3 and B3-R are two cards
and two approvals by construction. A writer that ever started verifying by
plot or by week would take the two approvals back into one, and section 4 of
the test is what says so.

**WHERE THIS DELIBERATELY DIFFERS FROM THE OFFICE RULE**, named rather than
buried: `seedReplantRounds` seeds the rounds whose week STARTS on or after
the day the transfer landed, so a replant that appeared on the 17th is owed
week 4 and not week 3. This offers it in week 3 all the same, because the
office asked for the 15th and asked for it LIVE. The two answer different
questions — the schedule PLANS what is owed, this OFFERS what a worker may
record — and **an offered row nobody ticks costs nothing**, which is what
makes the looser condition safe. Point 2 is the office saying so themselves.

**AND A ROW THAT IS TICKED LANDS AS CAPACITY EITHER WAY**, which is the half
that had to be checked before building any of it — or this would be *"a plot
the salary claim does not know pays nobody"* all over again.
`applyFieldRecords` keys the Worker Record tick on **the field record's own
id**, and `seedReplantRounds` has already pushed the replant into
`NURSERY_PLOTS` off the ledger with nobody pressing Save — so the record
places and the capacity is counted. What the office sees until they do press
it is the record named under `_fieldUnpaired`: *verified work that reached
the office and attached to nothing*. Named, never silent.

**THE FC PORTAL HAS NO SUCH GAP**, so there is no thinner copy to keep in
step: its plot picker is `shared_plots` filtered by permission, not the
schedule, so it has offered B3-R since the day Seedling Stock had it. The
worker's view was the one that reads a plan.

**Nothing to run in the database.** The whole of this is on the phone;
`worker_plot_batches` and the boundary were already there.

#### AND FOUR ROWS STAY FOUR ROWS: *ada buat B3-R?*

It shipped as a ROW per replant, and the office took that back the day they
saw it: *"我不要四行变八行 原本几行就几行 但是里面有选项 ada buat B3-R?"*.

**THEY ARE RIGHT ABOUT THE SCREEN, and the argument for two rows was about
the DATA.** A worker is handed a list and works down it, so doubling its
length to ask a question about one plot is that question asked in the most
expensive place on the phone — and the row it doubles is the row the office
keyed, which is what the list is supposed to be. So the row stays the
office's and **carries** the replant: `periodTasks` hangs it on the parent's
rows as `task.replants` rather than pushing rows of its own, the card draws a
chip per plot under the office's own question, and **one press writes a record
per plot ticked.**

**POINT 4 SURVIVES BY CONSTRUCTION, which is the whole reason the chips write
per plot rather than writing one record naming two plots.** `setVerified`
writes `.eq('id', id)` and the Verify Hub is a flat per-RECORD list, so two
records are two cards and two approvals — exactly as two rows were.

**THE FOUR ANSWERS MOVED OUT OF `splitDone` AND INTO TWO PURE FUNCTIONS**,
`plotsChosen` and `togglePlotPick`, which live in `workerTasks.js` beside it
rather than in the card — points 1 to 3 are now a property of the chips, so
that is where the test has to be able to drive them.

Six things in it, and four are rules this file already has:

- **NOTHING IS TICKED UNTIL SOMEBODY TICKS IT** — *"默认两个都不要打勾 有做
  才打勾"*. **ALL THREE DEFAULTS WERE TRIED IN ONE AFTERNOON** and the
  office's is the right one for a reason worth keeping: the other two both
  put a figure on a plot nobody had answered for. Parent-only left the
  replant unrecorded whenever the chips went unread — a crew's pay. Both-on
  recorded the replant whenever they went unread — a record the conductor
  can at least send back, which is why it was the better of the two wrong
  answers. Unticked costs a tap and says nothing untrue.
- **SO FINISHING IS REFUSED WHILE NOTHING IS TICKED**, which is the other
  half of that default: *"a swipe that writes nothing"* is the one thing the
  gesture this screen is worked with must never do, so it answers instead
  (`needsPick`, `wk.tickPlotFirst`). **ASKED BEFORE THE WALK IS STOPPED**
  (`askFirst` in both finishing handlers), because both build their argument
  with `track.stop()` and a refusal living only inside `complete()` would
  throw the walk away on the way to telling somebody to tick a plot — and
  asked again INSIDE `complete()`, because a toast is a sentence and a
  sentence is not a gate.
- **EVERY CHIP CAN BE UNTICKED, the last one included.** That is the way back
  to the state the row starts in, and a tick that cannot be taken off is a
  mistake nobody can correct. The save is what refuses an empty row, never a
  chip that will not move.
- **A ROW WITH NO REPLANT IS NOT ASKED AND SO IS NEVER EMPTY** — it has no
  chips, so there is nothing for anybody to answer, and it records the plot
  the office keyed exactly as this screen always did. `offered.length < 2` is
  that test and it is the whole difference between the two kinds of row.
- **A ROW ANSWERED ON THE REPLANT ONLY MUST NOT COME BACK.** `answers` is
  widened to `plotsOfTask`, which is the same list the chips offer — so the
  question the screen asks and the question *is this row finished* cannot
  come to disagree. Without it the office's own point 1 leaves the row on
  the list and the job is done twice, which is the one failure this screen
  must not have.
- **THE WALK AND THE PICTURES GO ON EVERY RECORD OF THE PRESS.** One walk
  really did cover both plots, so splitting it would be inventing a division
  nobody made — and **nothing in either repository sums `gps_distance_m`
  across records**, which was checked rather than assumed: every reader shows
  it per record. The same walk on two records is two true statements.
- **A PLOT REFUSED WHILE ANOTHER LANDED IS SAID OUT LOUD** (`wk.plotNotSaved`,
  six seconds). The row has left the to-do list on the strength of the record
  that went, so nothing will ask for the other again.
- **A HALF-REMOVAL WOULD HAVE LEFT A BADGE NOTHING CAN SET.** `task.replantOf`
  and `wk.replantOf` were the derived row's own mark; there are no derived
  rows, so both are gone and the test asserts their ABSENCE.

**WHAT IT COSTS, and it is the price of the layout rather than an oversight:
the row leaves the to-do list as soon as ANYTHING answers it.** So a worker
who records B3 today and means to do B3-R tomorrow has no door back — with
two rows there was one. It is not silent: the completed row NAMES the plots
actually recorded (`on`), so the gap can be seen, and the FC Portal can
record the replant at any time, its picker being `shared_plots` and not the
schedule.

**AND BOTH DONE STAY APART IN THE OFFICE'S WORK RECORD** — *"如果两个都有做
在operation work record里面记得要分开"*. **Nothing had to change for it, and
that was CHECKED rather than assumed.** Two plots ticked write two records;
`plotKey` in the office's `shared_maint_field.js` strips to letters and
digits, so `B3` is `B3` and `B3-R` is `B3R` — two keys, so `fieldKey` pairs
them with two different schedule rows and they can never merge. And
`applyFieldRecords` drops a record whose plot is not in `NURSERY_PLOTS`,
which is the one thing that could have made the B3-R record invisible
instead of separate: `seedReplantRounds` pushes a -R plot that Seedling
Stock files under the nursery and has had a `Cull3_Transfer_In` with
something still standing in it, with nobody pressing Save — which is exactly
the condition the worker's chip appears under. So the two conditions are the
same condition, and the record lands under its own B3-R group.

`tests/a_replant_is_a_choice_on_the_row.cjs` is 61 checks and **41 of them fail on
the previous build**, the headline one in the office's own words: *B3-R
standing does NOT make it eight rows → got 8*. It drives the shipped
`periodTasks`, the shipped chip rules and the shipped `splitDone`, and its
`onOf` helper is there because the first run **took the harness down** on a
`.on.join` against a previous-code row that carries no `on` — the trap its
own header warns about, met inside the file that warns about it.

**Nothing to run in the database**, and nothing to bump: this repository is
built by CI, so there is no `?v=` on anything here.

#### AND A STALE BALANCE OFFERED A REPLANT WITH NOTHING IN IT

The office, over two rows on their own Work Records list: *"28号U14-R U15-R
根本没有苗 没有的话 就不可以show 那工人怎么按到?"* Two workers recorded
U14-R on 26 Nov and U15-R on 28 Nov, and **both plots had been emptied by a
3rd culling weeks before.**

**THE LIVE RULE WAS NEVER THE FAULT, which was checked before anything was
changed.** The chip asks one question — which of this worker's -R plots have
seedlings standing — and `worker_plot_batches` answers `qty > 0` off
`shared_plot_batch_balance`, which has had **no row at all** for either plot
since the last transfer out. Asked online, neither can draw a chip. Nor was
it the schedule (the office keyed nothing for either plot that month) or the
FC (`nops_maint_extra_tasks` is empty in the whole database).

**THE HOLE IS THE CACHE, and it had no age at all.** `cacheBatches` wrote
`batchesAt` on every good read and **nothing ever read it back**, so a phone
that last got a good answer while the replant still had stock went on
offering it FOR EVER. Both records sat in the OUTBOX for days before they
arrived — their GPS stamps are on the right days and their `created_at` is
not — and a phone with no signal is exactly when the cached copy is reached
for.

**SO IT IS NOT ASKED AT ALL** (`BATCHES_GOOD_FOR_H`, nought). It shipped as
a day — one shift away from signal — and the office closed the rest of the
way in one sentence: *"只要一没有苗 不管怎样工人那边都看不到 做得到吗？？"*

**NOUGHT IS THE ONLY NUMBER THAT ANSWERS THAT, and the reason is physics
rather than taste: a phone with no signal cannot know a 3rd culling was
keyed an hour ago.** Any window at all is a window in which an emptied
replant is still being offered.

**WHAT IT COSTS WAS NAMED BEFORE IT WAS DONE, and the office chose it with
the cost in front of them:** a worker standing in a replant that really does
have seedlings, with no signal, is offered no chip either, and that morning
has to be keyed by the Field Conductor — whose picker is `shared_plots` and
has never asked this question. The direction is the safe one all the same: a
chip not offered costs a TAP; a chip offered wrongly costs a record against
ground with nothing growing on it, which the office then has to find,
question and send back.

**THE NUMBER STAYS A NUMBER** rather than the branch being deleted, so the
decision has one place to live and one line to change the day they want a
window back; `cacheBatches` still writes on every good read, so putting an
hour there is the whole of it. **Nought means NEVER, spelled out** rather
than left to `age > 0`, which would believe a copy written in the same
millisecond — a rule the office reads as absolute must not have a case in
it.

Four things in it, and two are rules this file already has:

- **NOTHING ELSE ON THE LIST IS TOUCHED.** The schedule, the plots and the
  records keep their own caches, so a worker offline for a week still has
  the whole of the office's own list — minus the replant chips.
- **THE AGE TEST STAYS THOUGH THE WINDOW IS NOUGHT**, because the window is
  one number and that is where it would bite. **MEASURED IN BOTH
  DIRECTIONS**, like the parked walk: a phone whose clock runs ahead caches
  in the future, and a one-sided test keeps exactly the copy it should drop.
- **A DROPPED LINE AGES THE CACHE TOO, and that is the path this most likely
  took.** `navigator.onLine` says yes on a dead network, so the read is
  attempted, throws, and `looksOffline` sends it to the same fallback — a
  fresh-only test on the `!isOnline()` branch would have closed half of it.
- **A REFUSAL IS STILL NOT A DROPPED LINE.** A database with no balance view
  answers an empty map and the board opens, exactly as before.

**WHAT IS NOT CLAIMED, and it is named rather than buried: this is the only
hole in the rule, not a proof of what happened on the 26th.** For the cache
to have been the route, that phone has to have had a good read while the
plot still had stock and none since — which its outbox makes likely and
nothing in the database can settle. The hole is real either way and had to
close; whether it is what those two workers pressed is not knowable from
here.

**The FC Portal's own `loadPlotBatches` keeps the un-aged cache**, and that
is a decision rather than an oversight: there the map is the batch TICK list
on the conductor's form, and a stale one offers a batch that has gone rather
than a plot that is empty. The day the office reports that, this is the same
one-line change, one file along.

**Nothing to run in the database.**
`tests/a_stale_balance_does_not_offer_an_empty_replant.cjs` is 18 checks:
**6 fail on the build before any of this, and 4 on the build that had the
day-long window** — the headline one being *a balance read AN HOUR ago
offers nothing either*, which is the office's sentence asked at its
hardest.
It **lifts `loadPlotBatches` out of the shipped file** — that module pulls in
supabase and the outbox — and drives the OLD body with the new window in
scope, so the previous build fails by NAME rather than leaving ten checks
unasked. Its own `ok()` takes a CONDITION, and the first run of this file
passed on the code it was written to fail, because an array handed to it is
truthy whatever it holds, `[]` included: every comparison of a value goes
through `eq()` now.

### AND A PLOT THE OFFICE NEVER PLANNED AT ALL: the FC adds the row

The replant work above ends by saying the worker's list is the office
schedule and nothing else. The office took the next step off that sentence
themselves: *"如果worker那边没有的schedule 我想要FC可以帮忙加 加了以后工人才
开始做就有track record了"*.

**THE CONDUCTOR COULD ALREADY RECORD IT, WHICH IS WHY THIS IS ABOUT THE
WALK.** His own plot picker is `shared_plots` and not the plan, so a job on a
plot the office could not name on the 1st has always been keyable at his end
— and the record then carries HIS morning: no worker, and no track. A GPS
line is recorded by the person who walks the plot, and until there is a row
on the worker's list there is no way for that person to record anything.

**IT IS NOT WRITTEN INTO THE PLAN, and that was the decision rather than a
detail of it.** `nops_maint_state.payload` is written WHOLE by the office's
Work Maintenance page on every Save Schedule, so a row a phone put inside it
is one the next office save drops silently — possibly while somebody is
standing in the plot. So the rows live in `nops_maint_extra_tasks` beside the
plan and are merged on the phone, which is the same shape the replant chips
already use: `src/modules/maintenance/extraTasks.js` is the whole rule, pure,
rows in and rows out.

**TWO READERS, ONE RULE, AND THAT IS WHY THE MERGE IS A FILE OF ITS OWN.**
The worker holds the plan as ONE flat list (`periodTasks`) and the conductor
holds it as one list per work type (`tasksByWeek`), so the question *is this
job already planned* is asked in two shapes. Asked twice it would drift, and
the drift has exactly one symptom: the conductor presses Add, the office keys
the same row, and his copy stands on his screen alone. `plannedHas` is that
question and `withExtraByJob` is the conductor's half of it.

Seven things in it, and five are rules this file already has:

- **THE PLAN WINS.** The office keying the very row he added is the ordinary
  way one of these ends, and the same job twice on one list is the job done
  twice — the one failure this screen must not have.
- **MATCHED ON THE CHEMICAL AS WELL AS THE PLOT.** P and D are two sprays on
  one plot in one week and this system has always told them apart by their
  chemical, so suppressing on the plot alone would take his D spray off the
  moment the office keyed the P. The one case that cannot be told apart is a
  row carrying NO chemical: there is nothing to compare, so any planned row
  for that job and plot stands it down — erring towards one row rather than
  two, because a row lost is a row somebody can see is missing and add
  again, and a row twice is a plot sprayed twice.
- **THE CHEMICAL IS THE OFFICE'S OWN, TAKEN OFF THE PLAN, and never typed.**
  A conductor adding a thirteenth plot to a round of twelve is adding it to
  THAT round, so the answer is the distinct chemicals the planned rows
  carry — which cannot come to disagree with them, where a second derivation
  off the payload could. Where the office planned nothing for the week there
  is nothing to take and the row carries none, which is honest and is what a
  weeding row has always looked like. A chemical keyed by hand would be a
  second spelling of one the office already named, and the two would not
  pair when the record reaches the office.
- **A REMOVAL IS A RECORD AND NEVER A DELETE**, and the unique index is
  PARTIAL on `removed_at` so the same plot can be added again afterwards.
  Same choice the rejected signup and the admin-closed plot made.
- **THE CROSS IS A SIBLING OF THE CHIP, never a child.** The chip opens the
  row, so a cross inside it fires both — and a button inside a button is not
  a thing a browser will draw anyway.
- **IT IS A PANEL AND NEVER A `prompt()`.** A prompt is dismissed out of
  habit, and a cancel that looks like a save is the one shape this screen
  must not have.
- **THE BOUNDARY IS ASKED ON THE PHONE AND IN THE DATABASE.**
  `worker_extra_tasks` scopes by PLOT — not merely by nursery, which
  `worker_schedules` does — because `worker_submit_maint` refuses a save
  against a plot `worker_plots` does not return and raises 42501. A row
  offered outside the boundary is a plot somebody walks and is only then
  refused for, AFTER the walk.

**THE DIAL'S OWN RULE HAD TO BEND, and it is named rather than buried.**
*"Nothing due is nothing to record, so the column is not a target"* was right
for as long as the form could only confirm what the office had planned. A
conductor who may add needs to reach exactly the sheet with no plots on it —
a job the office planned nothing for is the likeliest place a row is missing
— so `canAdd` makes an empty column pressable for him. Still greyed, because
nothing is due.

**MAY HE? `maySchedule && mayRecord` and nothing narrower**, which is exactly
*this person reads the plan and records work against it* — the two things an
added row sits between. It is DELIBERATELY NOT a switch of its own: every key
in `MAINT_FUNCTION_DEFAULT` defaults ON, so a new one would be handed to
everybody on the morning it shipped and would have to be added to the
office's own copy in the other repository before it could be narrowed at all.
The day they want it narrowed, that is the one line. **A worker cannot add**
by construction rather than by a rule — `workerMaintSource` has no
`addExtraTask`, so the button is not there.

**WHAT IT COSTS, and both are named: the store figures do not move**, because
`weekUsage` is the office's own arithmetic over the payload and an added plot
is not in it — so a conductor who adds a plot draws its chemical knowing he
added it. And **the office sees nothing until the work is done**, which is
their own answer (*"工人做了才出现"*): the record arrives, the conductor
verifies it, and the Work Maintenance page turns a verified record matching
no planned round into a row of its own. No office screen was added for this.

**And where the row lands is the SORT'S business.** `periodTasks` orders the
whole list by plot and then by work type at its foot, so pushing is enough —
an added row reads as an ordinary row among its plot's other jobs. Splicing
it in by hand was tried first and was a second, worse copy of that ordering.

**THE SQL SHIPS WITH THIS** —
`shared/RUN_ME_fc_adds_a_row_for_the_worker.sql` in the office repository, and
a worker is `anon`, so there was no way to do this without one. A database
that has not run it answers an EMPTY LIST on every read, so the board behaves
exactly as it did before; a PRESS is refused by name and the message says
which file to run, because a swallowed press reads as a broken button rather
than an unset one.

`tests/the_fc_adds_a_row_for_the_worker.cjs` is 58 checks and **34 fail on
the previous build**, the headline one in the office's own terms. Its
`safeAsync` is there because `safe` around a dynamic `import` is not safe at
all — the callback hands back a promise, so the throw lands on the `await`
outside it and **took the harness down** on the previous code, where
`extraTasks.js` does not exist. Same trap the file beside it warns about, met
again.

#### AND THE CHEMICAL COMES OFF THE SCHEDULE, upcoming rounds included

The office, over the panel they had just been given: *"add plot过后的chemical
从schedule拿 例如N16 15号做好transplant 要做pxd 但schedule里面没有 你就去
schedule里面看接下来被安排的round有什么然后pull进来这个drop down"*.

**IT WAS THE PLANNED ROWS AND NOTHING ELSE, WHICH ANSWERS WITH NOTHING IN
EXACTLY THE CASE THE PANEL EXISTS FOR.** `mergeWeekTasks` can only name a
chemical where a plot is TICKED, because the chemical rides on the row — so
the round a conductor is standing in, which by construction is a round the
office put nobody on, offered him no chemical at all and the row went in
carrying none. Honest, and the weaker answer: on P & D the chemical is the
one field that tells two sprays of one plot apart.

**THE CONFIG NAMED IT THE WHOLE TIME, and that is the deeper half of the
fix.** `pdConfig.W3.P` is the office saying *round 3's P spray is Antracol*
whether or not anybody is on it, and `weekTasks` never looks at it except
through a tick. `roundChemicals` in `schedule.js` is that read —
**spelled by the SAME expressions `weekTasks` uses**, so an added row and a
planned one cannot come out differently and still pair when the record
reaches the office. Change one, change the other; the test drives both over
one payload rather than restating either.

**`chemicalsForAdd` in `extraTasks.js` is the walk** — this round, then the
rounds AFTER it, and never a round before it — and at each one
the office's own ticked ROWS first (a conductor adding a thirteenth plot to a
round of twelve is adding it to THAT round, combinations included), then the
round's configured names.

Five things in it, and three are rules this file already has:

- **AN EARLIER ROUND IS NEVER OFFERED.** It was offered last for a day and
  the office took it off: *"我现在加的是第二个星期的 不应该出现cyper"*. A
  round that has gone by is not this week's spray; with nothing in this
  round or after it, the dropdown offers no chemical.
- **THE ROUND RIDES ON THE OPTION, NEVER IN THE STRING.** The stored chemical
  is the office's own spelling and nothing else; `week` sits beside it so the
  panel can SAY which round an option came from, which it has to the moment
  they can come from more than one. A chemical spelled *"Antracol … Round 4"*
  is a spelling the office never wrote.
- **IT IS NARROWED TO THE SHEET'S NURSERY**, the way the plot list is. On All
  nurseries `schedule` holds a row per nursery, and offering BNN's spray for
  a UNN 1 plot is a chemical the office never named for that plot's round.
- **A LONE CHEMICAL WAS SHOWN AND NOT STORED**, which was a plain fault found
  while doing this: with exactly one option the panel drew it as text, left
  `addChem` empty and sent `chemical: null` — so the commonest case of all
  wrote a row with the office's own answer missing from it. `chemPick` is the
  one place the panel decides, and a pick no longer on offer counts as no
  pick rather than as itself.
- **A PLAIN STRING IS STILL READ.** The options are objects now; a caller
  from before behaves exactly as it did.

**WHAT IT COSTS, named rather than buried: an added row can carry a LATER
round's chemical.** It is filed in the week the conductor is standing in,
because that is when the work has to be done, so the office may see a week-3
row spelled with round 4's spray. That is their own instruction, and the
alternative — moving the row to round 4 — is a row the worker cannot reach
today, which is the whole thing this was built to fix.

**Nothing to run in the database.** `chemical` has been a column of
`nops_maint_extra_tasks` since it was created; the whole of this is on the
phone. Section 15 of the test is 21 checks and **7 fail on the previous
build**, the first in the office's own shape: *a round the office configured
and put NOBODY on still offers its chemical*.

## A PHOTO THAT WILL NOT UPLOAD IS NEVER DROPPED IN SILENCE

The office, over the Work Records list: *"FC 说自己每个plot都有拍照 但是现在有
一部分HQ看不到 FC说拿不到照片因为是用system拍的"*. Their screen read **No
photo** in red down a column of plots the conductor had photographed — and
the pictures were taken with the APP CAMERA, so there is no copy in his
gallery to go back to.

**`uploadMaintPhotos` SWALLOWED EVERY FAILURE INTO A `console.warn` AND
HANDED BACK THE URLS IT HAD.** The record then saved, the conductor was told
it saved, and the picture was gone — on a phone, in a nursery, where a
200 KB upload failing is the ordinary weather. Its own comment argued for it
(*"a Field Conductor should not be made to key the job again because the
signal dropped on a picture"*) and the first half of that is right; what it
got wrong is that **a dropped line is a reason to WAIT, not a reason to
throw the picture away**.

**THE SPLIT IS THE ONE EVERY OTHER WRITE HERE MAKES**, and the machinery was
already underneath it: the queued job carries the data URLs, so raising
hands the whole record to the outbox and the picture goes up on the next
sweep.

| | |
|---|---|
| the LINE (`looksOffline`) | **raise.** `submitRecord` queues the record WITH its pictures and nothing is lost. |
| a REFUSAL — a policy, a type, a size | the work still saves (a morning must not be lost over a picture) and the COUNT comes back, so the screen says it. |

Four things in it:

- **A BUCKET THAT ANSWERS NO URL AND NO ERROR IS COUNTED**, not ignored.
  Without that the record saves pointing at nothing and nobody is told —
  which is the fault, one branch along.
- **THE MESSAGE REPLACES THE SAVED LINE rather than following it.** One
  toast replaces another on this screen, so said after it, *saved* would be
  the last thing left standing and the photo is the part that did not
  happen. It still says the record is saved, because it is.
- **BOTH SAVE HANDLERS** — the sheet and the form — read it back. One of two
  is the thinner copy this file is full of.
- **The worker portal already said its half** (`photosDropped`, for a
  refused TICKET) and is untouched. Its per-picture loop is the same
  best-effort shape and is the next one to carry this, the day the office
  reports it from a worker phone.

**WHAT IT DOES NOT DO IS TELL YOU WHICH ONE HAPPENED TO THE PICTURES THAT
ARE ALREADY MISSING**, and that is not knowable from here — this environment
cannot reach Supabase. `shared/CHECK_why_a_maintenance_photo_is_missing.sql`
in the office repository is what answers it off the data: whether the
`documents` bucket is public at all, which records carry no link, which
links name a file that is NOT in the bucket, and — the good news case — any
file sitting in the bucket that no record names, which is a picture that can
still be put back.

`tests/a_photo_that_will_not_upload_is_said.cjs` is 25 checks and **16 fail
on the previous build**, the headline one being *sendRecord does not save the
row either → got 1*: on the previous code a dropped line wrote the record
with no photo. It **lifts `uploadMaintPhotos` and `sendRecord` out of the
shipped file** rather than importing them — `data.js` reaches
`supabaseClient.js`, which reads `import.meta.env` and is undefined outside
Vite — and reads every answer through `URLS`/`REF`/`PREF`, because the
previous code hands back a bare ARRAY and `r.urls.length` **took the harness
down** on it with every check underneath unasked. Same trap, again.

### AND NOTHING HAD EVER ASKED FOR A PHOTO: 至少三张

The office ran the office-side checks on the real data and the answer was
not the one anybody expected. **The bucket holds 3,628 photos and not one
of them came from a worker phone**, because the company photos switch is
stored `false` — so 0 of 63 workers may upload, and the wall of *No photo*
the office was reading was the records a WORKER PHONE keyed. They settled
that half in one line: *工人本来就不需要拍照*.

**WHAT WAS LEFT IS THE CONDUCTOR OWN RECORDS, and they are 99% clean** —
Amri 331 of 335, Handan 442 of 447, Lalu Aenal 341 of 342, Azhar 9 of 9. So
the Field Conductor was right the whole time. About **ten** records carry no
photo, the silent-drop fault above is why, and those pictures are not
recoverable: the office-side restore swept every plot and proved nothing
was left waiting.

**SO THE QUESTION BECAME THE FLOOR, and there was none.** A save needed a
plot, a date, a work type and a name — a conductor could finish a morning
having photographed nothing and the screen said nothing. The office asked
for **at least three**, which is every slot filled, `MAX_PHOTOS` being 3.

**THE COUNT WAS WRITTEN TWICE and that is the part worth keeping.**
`const MAX_PHOTOS = 3` sat in `WorkSheet.jsx` and again in
`MaintenanceModule.jsx`, which cost nothing while it was only the number of
SLOTS — and the moment it is also the number REQUIRED, two copies is the two
forms demanding different things. **`PhotoSlots.jsx` owns both numbers now**,
beside the control they are about, the same way `WhoDidIt.jsx` owns
`needsWhoDidIt`; both forms import them.

`needsPhotos(min, value)` is the one test, asked at the button AND inside
its own `onClick` in both forms, because a disabled attribute is a paint and
not a gate. It counts what is IN the slots and never their length: the slots
keep their numbers, so a cleared first slot is two photos.

**THE EXEMPTIONS ARE ONE NUMBER, not three conditions in two files.** Each
form works out a single `photoMin` and hands THAT to `needsPhotos` and to
`PhotoSlots` alike, so what the screen says and what the button allows
cannot come apart. It is nought for:

- **photos switched off**, where there are no slots on the screen at all.
  Required there, the form could never be saved by anybody — and that is
  not hypothetical, it is the state 63 workers are in.
- **an existing record being EDITED.** Its photos either exist already or
  exist nowhere, which the restore proved by sweeping every plot and finding
  nine. Demanding three to put a crew name right is *a lock that protects a
  mistake rather than a figure*, which this file already says one screen
  along.
- **a CORRECTION on the work sheet** (`isDone(plot)`). It opens with empty
  slots over a record that already carries its three, and a save APPENDS
  rather than replacing (`saveRecord`, `[...already, ...up.urls]`), so
  asking for three more is asking for one morning to be photographed twice.

**IT IS SAID WHERE THE SLOTS ARE, never beside the button**: somebody short
of a photo has to be told at the thing they are about to press.
`mt.photosRequired` in both languages, and **`mt.photoOptional` is
suppressed under a floor** — Optional is a lie the moment one is set.

**THE WORKER PORTAL IS NOT IN THIS**, by construction rather than by a rule:
`WorkerTasks.jsx` is its own screen and says in its own words why it is not
this module with a flag. Section 7 of the test asserts the ABSENCE, because
a later hand importing the rule there would take photographs away from the
one group the office deliberately exempted.

**Nothing to run in the database.** `tests/a_record_needs_its_three_photos
.cjs` is 37 checks and **23 fail on the previous build**, with 9 more not
asked there because the rule does not exist to lift — a named failure rather
than the harness dying, which is the trap the file above it met twice.

## AN EDIT OPENS ON THE WORKER THE CARD NAMES, and must not take the record off them

The office, over B7-R on the 15th: *"sejarah里面已经有Yuyak了 但是如果我按
Ubah 一打开 工人又要重新选"*. The history card reads **Yuyak**, the form
opens with nobody ticked, and the one thing somebody at a desk is least able
to check is whose morning it was.

**TWO READERS OF ONE FACT, AND THE FORM WAS THE THINNER ONE.** `didTheWork`
answers in two branches — the `worked_by` tick list, and, where that is
empty, a `reported_by` the REGISTER knows, which is a worker who saved the
job from their own phone. The card asks it. The form split `worked_by` and
nothing else, so on a worker's own record it had nothing to read.
`crewForEdit` is that second reader gone: the card and the form now answer
off one function, and record **4218** (B7-R, 15 Dec, `worked_by` empty,
`reported_by` Yuyak) is the shape the test drives.

**IT ANSWERS IN THE REGISTER'S OWN SPELLING, which is the one thing the
caller cannot do for itself.** `WhoDidIt` lights a chip on
`picked.includes(w.full_name)` — EXACTLY — while `reported_by` is keyed
loosely and the live table really does carry *"Lalu Aenal mashuri"* beside
the register's own capitals. Pre-ticking the stored spelling lights no chip
and then writes a SECOND spelling of one person on save, which is a worker
with no column on the office's own sheet. Same rule as `replantParent`
answering in `plotKey` spelling, one module along.

**NOTHING IS PRE-TICKED THAT CANNOT BE UNTICKED**, so it is the CHIP roster
that is asked and never a wider list: with the Workers switch off there are
no chips, so it answers `[]` and the record is left exactly as it was.

### AND THE EDIT WAS ERASING THE WORKER, which nobody had seen

The half found while doing it, and it is a crew's pay. `saveRecord` writes
`reported_by` on **every** save, UPDATE included, and `handleSave` passed the
conductor's own name — so a conductor correcting a plot on a record a WORKER
saved replaced Yuyak with himself. With `worked_by` still empty (the fault
above), `didTheWork` then read it as **nobody ticked**, in amber, on a record
that had a worker's name on it a moment before. The office's own claim pays
that morning to nobody, and nothing anywhere says so.

**WHO KEYED IT IS A FACT ABOUT THE MORNING, NOT ABOUT THE CORRECTION**, so
an edit keeps it. A record carrying none, and every NEW record, is still the
person at the keyboard. The live table shows how it was being lived with:
every worker-phone record on B7-R has a PAIRED conductor record of the same
day and job, keyed again by hand.

**Nothing to run in the database.** The whole of it is on the phone.
`tests/an_edit_opens_on_the_worker_it_shows.cjs` is 21 checks and **19 fail
on the previous build**, each by NAME — every lifted rule answers a sentence
where it is absent rather than taking the harness down. The three that pass
on both are the controls in section 4: what must not move did not. Section 5
drives the office's own press end to end — open, save, read the card back —
and its CONTROL is a conductor who ticked nobody, who must still be nobody
afterwards, because without it every check passes just as green on a build
that pre-ticks the conductor on every record.

Its section 4 lifts the `reportedBy:` EXPRESSION out of `handleSave` and
drives it, rather than searching the file for words: the words are in a
comment explaining why the conductor's name is not written, which a plain
search reads as it still being written. Same trap, again.

## `ROLES` in `maintenance/helpers.js` is the office list, copied

It is what `isKnownRole` asks, and `isGeneralWorker` reads that to decide
whether somebody lands on the Work Maintenance tick sheets: a known role
that is not General Worker is NOT on them, and an unknown one falls through
to the free-text test. So a role known in the office and unknown here is a
worker who is on the sheets on one side of the system and off them on the
other — the shape of nearly every fault in this file.

The original is `ROLES` in `mjm-ai-system/scan/scan_workers.html`, which
says the same of this copy. **Estate Manager and Admin** joined both the day
the Team Board grew a row for each, along with Gardener and Driver, which
were roles with no row and whose people sat in **Other** — the row that
means *a role nobody recognises*, over roles the list names perfectly well.
Change one, change the other.

## A DO number on the form is a preview

The database hands out the real one (`shared/RUN_ME_do_number_never_repeats.sql`
in the office repo moves a number already taken to the next free one), so
`persistDO` and `flushDOQueue` take the number off the inserted ROW, and a
retry is recognised by `client_uid` (one id per press of Save), never by the
number. `insertDORow` in `src/modules/do/data.js` and `sendDO` in the Admin
Portal's `src/lib/mobileQueue.js` are the two copies. Change one, change the
other.

## The plots come from Seedling Stock, and the Nelos form was the last holdout

A plot is added in ONE place — **Seedling Stock Management → System
Settings → Add Plot**, which inserts a row into `shared_plots`. Nearly all
of this portal already reads it: PALMS (`modules/palms/data.js`,
`modules/palms/officeConfig.js`), the maintenance board
(`modules/maintenance/data.js`) and the DO module (`modules/do/data.js`).

**`src/components/NelosNewCase.jsx` did not.** It carried the four ranges
written out — P01-P52, B01-B14, U01-U18, N01-N20 — with a comment saying the
list was copied from the hub's dock, which copied it from the audit module.
So a plot the office added could not be named on a case at all, and **the
live case is the transfer plots**: a `-R` plot is made by a 3rd-culling
transfer and is in no hardcoded range anywhere, so the one plot a Field
Conductor most needs to raise a case about was the one plot the form would
not offer him.

`src/lib/nurseryPlots.js` is the read. Four rules, and the first two are why
it is shaped that way:

- **THE RANGES ARE THE FALLBACK, and they were the FLOOR for a day.** The
  office asked for the other half the same afternoon — *"i deleted a plot,
  make it remove from all modules too. i added a plot, make it add for all
  modules too"* — and the floor was exactly what stopped the ✕ on the
  settings page doing anything. So the LIST is what Seedling Stock holds
  where the office has keyed something, and the range answers where they
  have not.
- **A READ THAT FAILS CHANGES NOTHING**, which is the fail-open rule
  everything here follows: an empty plot picker is a form nobody can fill in.
  So `mergePlots` takes an **`ok`** beside the plots and only a reply that
  really ARRIVED narrows anything — an empty object cannot be told from a
  refusal, which is the shape that would have emptied every picker in the
  company at once. It is also asked **PER NURSERY**, because the Pre Nursery
  is counted in trays and may have no row at all, so a global test would wipe
  P01–P52 off every form. **What it costs:** if `shared_plots` is short of a
  row, a plot nobody deleted stops being offered —
  `shared/CHECK_which_plots_each_module_offers.sql` in the office repository,
  section 4, names every one of them.
- **THE NURSERY IS MATCHED ON LETTERS AND DIGITS** — `shared_plots` says
  "UNN 1" with the space where this form keys `UNN1`, the same `nurseryKey`
  rule as everywhere else. A plot under a FIFTH nursery is left out: there
  is no option on the form to put it under.
- **AND THEN THE LEADING ZEROS OFF THE NUMBER**, which letters-and-digits
  alone does not do and which took a test to see. These ranges are PADDED
  (`B01`) and the office types `B1`, so on letters and digits those are two
  keys: the office's plot was added BESIDE the range's and the picker offered
  one plot twice under two spellings. `B04-R` and `B4-R` go the same way.

**`Mobile/src/lib/nurseryPlots.js` IS THIS FILE, word for word**, and
`shared/shared_maint_plots.js` + `audit/audit_plots.js` + `loadPlots()` in
`shared/shared_nelos_dock.js` are the office repository's copies. Different
repositories cannot import from each other, so the only thing keeping the two
phone copies in step is a check — section 5 of
`mjm-ai-system/tests/a_plot_added_in_the_office_reaches_every_module.cjs`
compares them with the comments stripped. Change one, change the other.

That test is where the whole of this is held, office side and phone side
together, because the question it answers is whether a plot added once
reaches every module — and that cannot be asked one repository at a time.

## The Nelos raise form takes an optional location

`src/lib/latLng.js` is the parser, the Detect call and the column probe, and
it is the SAME FILE in `Barcode_Counter` and `Mobile`, word for word;
`parseLatLng` is also in the office repository twice (`shared_nelos.js` and
`shared_nelos_dock.js`). Change one, change the others. The box is not drawn
until the database has `nelos_cases.location_lat` / `location_lng`
(`shared/RUN_ME_nelos_case_location.sql` in the office repository), empty is
allowed, and something typed that is not a coordinate is refused before
anything is sent. `mjm-ai-system/CLAUDE.md` has the whole of it, and
`tests/a_case_can_carry_a_location.cjs` there compares the copies.

## A plot already culled is not on the 2nd cull case

From the 7th, opening this app opens the month's 2nd cull cases, one per
nursery, through `nops_2nd_cull_open_fc` — and the office Batch Record page
does the same, so **whichever runs first is the one that stands.** That is
why a rule about what goes on the case has to be in BOTH, and
`secondCull.js` has said so in its own words since it was written.

The office, over U13 on the December case: *"U13 虽然schedule上是12月的2nd
cull, 但实际上我11月已经提早做了 … 如果该月的list里面有batch in a plot 已经
verify了 就要remove"*. **The due rule is a DATE** — the fourth month after
the first transplant — so it cannot know somebody went early, and the case
is a list of work that is NOT done.

`culledKeys` and `withoutCulled` are the rule, pure, beside `dueItems`;
`SecondCullCard.jsx` reads the rows. Four things in it:

- **THE UNIT IS "batch in a plot"**, the office's own words. A plot with one
  batch culled and one not keeps its row, carrying only the batch owed.
- **A nursery left with nothing is DROPPED**, which is the same thing as
  having had nothing due: the database writes the month row with no case, so
  the month is still whole and the drone case still fires.
- **IT READS EVERY 2ND CULL ROW rather than scoping by an `in` on the due
  batches.** The key is `plotKey`/`batchKey`, so a scoped read would match
  the column only while every `batch_name` is plain alphanumeric — true of
  all 658 transplant and cull rows today, and luck rather than a rule. It is
  one cull per batch per plot, about fifteen a month, and the read is paged.
- **A READ THAT FAILED OPENS NOTHING.** The case opens ONCE a month and the
  database returns early ever after, so a list that could not be checked is
  a list that is wrong for the month with no way back. Throwing leaves the
  month unopened and the next load asks again. This is the one place here
  that does not fail open, and the reason is that the write cannot be undone.

**The office's own 2nd cull LIST still shows a culled plot**, read-only and
marked Verified — it comes off the CASE and nowhere else.
**Nothing to run in the database.** `tests/second_cull_shows_from_the_7th
.cjs` is 24 checks and **10 fail on the previous build**, each by name.

## One order, two scan points, and a reset that clears one phone

An order is often loaded from two places at once. **A scan point is a
phone**: `myScanPoint()` in `src/modules/scan/scanPoints.js` makes an id
once and keeps it in localStorage (`mjm.scan.point.v1`); the name is what
the screen says and defaults to the person signed in. Every scan row carries
`scan_point` / `scan_point_name`, and the card shows a count per point,
mine first.

- **Overlap was already refused** by the unique (consent_id, barcode) and
  the realtime feed; the refusal now NAMES the place that has the seal
  (`scan.duplicateAt`), scanned or keyed alike.
- **A scan goes up the moment it is taken, when there is a line.** It was
  held on the phone until Issue DO, so the office seal log could only go
  green once a DO existed; the office then asked: *"如果有网线，就直接。没有就等
  有的时候就同步"*. `saveScanRecord` queues every scan and the scan screen
  flushes straight after (`navigator.onLine ? flushScanRecords()`); with no
  line it waits for the app-wide tick or the `online` event. A job an older
  build queued with `committed: false` is sent too. Issue DO still marks its
  seals committed (`commitScans`), which keeps them out of a reset.
- **Reset clears this phone's scans with no DO yet, on both sides**
  (`resetMyScans`): the queued ones leave the outbox (`resetUnsynced`, no
  line needed), and the uploaded ones are deleted by `fcportal_reset_scans`
  (`resetScansOnServer`, this point only, never a row with a `do_number`),
  then a broadcast tells the other phones. With no line it clears what is
  queued and says how many are already in the cloud. It refuses the server
  half while a DO of this order is still in the DO queue, because the
  server would read those seals as free.
- **Sync re-reads EVERY order this phone holds seals for**, not only the
  open one, so a scan record deleted in Supabase leaves the front page
  without each order being opened.
- **The table is the answer for anything synced**: on every read of the
  order, a seal the table has not got and the outbox is not holding comes
  off the phone, whichever point it names (`reconcileWithServer`, the
  outbox read BEFORE the table). That is a seal refused on upload, reset
  elsewhere, or deleted in Supabase.
- **With a line, two phones see each other's seals within seconds**
  (realtime), so the no-overlap guard and the cap across points hold. A
  phone with no line sees the other's only once both have uploaded. The database still refuses the
  overlap (unique consent_id, barcode) and the overflow
  (`fcportal_scan_cap`) on upload, and the refused seal then comes off the
  phone with a message.
- **A DO carries this phone's own seals** (`sealsMineForDO`), plus any
  earlier seal that names no point, never another place's.
- **The order quantity is counted over every point** (`orderRoomLeft`): 9
  ordered and 9 taken at the other place means this phone is refused. The
  database trigger `fcportal_scan_cap` asks the same per AL, which is what
  settles two phones taking the last seal in the same second; the phone
  reads `MJM_ORDER_FULL` and takes the seal back.

## A DO is sent once, and a queued one is never lost

Three causes of a twin DO and two of a missing one, all in
`src/modules/do/data.js` / `EntryModal.jsx`:

- **One press id per FORM** (`pressIdRef`), and a double tap is refused
  (`savingRef`), so two taps are one `client_uid`.
- **`flushDOQueue` is single-flight** — a module promise plus
  `navigator.locks` across tabs. Two sweeps used to send the same queue.
- **An item leaves the queue the moment its insert lands**, re-reading the
  queue each time. The old flush wrote back the list it read at the START,
  which threw away any DO queued while it ran.
- **A database without `client_uid`** finds a lost ack by signature
  (order, day, total, first line) before inserting again.
- **A stuck item is SAID**: the amber banner on the scan screen counts the
  queue, shows the last error and offers Send now.

`tests/one_order_two_scan_points.cjs` and sections 8 to 11 of
`tests/a_do_is_numbered_at_save.cjs` hold it.

## The Sync button says WHAT refused, and a dropped packet is not a failure

"My phone sync always fails" came with a screenshot of a red cross and
nothing else, because that was all the button could say. The failed step
and its reason lived in the button's `title`, which a phone cannot show.
Three things in `src/lib/syncAll.js`, `src/modules/palms/sync.js` and
`SyncButton.jsx`:

- **`runStep`**: each step has a 60s ceiling and ONE retry when the error
  looks like the line. A refusal from the server is not retried. Seven
  network steps each one packet from a red cross is a button that "always
  fails" while all seven work.
- **PALMS sends what differs.** `push()` upserted every entry on the phone,
  and a phone that has pulled holds the whole estate, so each press was
  thousands of rows in one statement: the step that times out, and one
  refused row sank the lot every press. `pull()` now records the server's
  copy beside the DB (a WeakMap, never saved) and `entriesToSend` /
  `historyToSend` send only what is dirty, new or different. With no
  snapshot it sends everything, as before. Upserts go in chunks of 300.
- **The reason is on the screen.** `syncPalms` records why it answered null
  (`palmsSyncError()`), and a panel under the header names every failed step
  with its error for 20 seconds or until tapped. If a sync still fails, that
  panel is what to ask for.

The DO queue is part of the press now too. `tests/sync_reports_what_refused.cjs`
(8 checks fail on the previous code; `PREV_DIR` runs the comparison half).

## A DO opened off a scan is complete before it saves

The office: after the barcodes are scanned, the DO number, delivery date and
customer name are fixed; nursery, plot and batch are compulsory on every
item; the car plate photo and the customer signature are compulsory; and the
one button is **Save & Continue** (it read Save & Sign DO).

- **`fromScan` is `scannedQty != null`** — the scan screen is the only caller
  that passes it. The DO screen's own form (a paper DO the AI reads, whose
  date and customer it may take off the paper) keeps its old rules; only the
  button wording is shared.
- **`missingForScanDO` in `do/qty.js` is the rule**, pure, and answers a LIST.
  The button is greyed until it is empty and the amber box above it says
  what is still needed — a button that will not press and says nothing is
  reported as a broken app. `save()` asks it again, because a disabled
  attribute is a paint, not a gate.
- **The batch is asked only of a plot that offers batches.** A Pre Nursery
  plot, or a balance that could not be read, has none to pick, and demanding
  one there is a form that can never be finished.
- **`SignaturePad` takes `onSigned`**, because `hasSig()` is a ref and the
  form could not otherwise redraw when the customer signs.
- **A tap outside the form does not close it** off a scan: the backdrop
  closing threw away a signed form. Cancel still closes.

`tests/a_scanned_do_is_complete_before_it_saves.cjs` renders the real form; 12 of its checks fail on the previous code.

## The dock obeys the column of the portal it is drawn over

The floating dock (the M coin) is drawn over the Worker Portal too, on a
phone also signed in with a staff account, and it read only the FC Portal
column, so PALMS, Culling and NELOS unticked for workers still showed there.
`dockPortalOf(pathname)` picks the column (`/worker` → Worker, else FC) and
`dockActionOn(column, action)` decides each action off `DOCK_ACTION_KEY` in
`src/lib/portalSettings.js`: palms, culling, nelos, verify, mata_malam,
siram_go. Those keys are rows of System Setting → Portal View & Function in
`mjm-ai-system/scan/scan_system_setting.html`. Change one, change the other.
Absent is ticked (only an explicit off hides); the Worker column is read in
the dock and kept on the phone, failing open. Nothing ticked draws no coin.
`tests/the_dock_obeys_its_portal_column.cjs` (7 of 11 fail on the previous code).

**Every signed-in worker gets the coin, and the header carries neither link.**
A phone with a staff account has the app-wide coin. A worker signed in with
the PIN alone gets the Worker Portal own (`PinWorkerDock` in
`WorkerPortal.jsx`, `FloatingDock pinWorker={{company, token}}`), which
offers ONLY Mata Malam and Siram Go: a PIN sign-in is `anon` and cannot read
what PALMS, Culling, NELOS or Pending Verification read. Each still obeys the
Worker Portal column (`identity.company`, handed over at sign-in), and with
both off there is no coin.

**The app-wide coin opens Mata Malam as the STAFF ACCOUNT**, through
`mata_malam_staff_session` (`shared/RUN_ME_mata_malam_staff.sql` in the office
repository), even on a phone holding a worker PIN too, so what it shows follows
the FC Portal column of System Setting. With no answer it opens bare.
`openMataMalam(token, { staff })` in `MataMalam.jsx`;
`tests/mata_malam_is_in_the_dock.cjs`.

**And each worker's own record can take either away.** The Jobs ticks on
the Worker Namelist (office) are `portal.modules.mata_malam` / `.siram_go`,
handed to the phone by `worker_portal` and passed in as
`pinWorker.modules`; only an explicit false hides one. The database also
refuses a Mata Malam check-in for an untick
(`shared/RUN_ME_worker_jobs.sql` in the office repository).

## The FC verifies each Mata Malam night on the Pending Verification board

A third section under Loading Seedlings and Transplanting: one card per
night per location, drawn like a row of the office Monthly Night Watchman
Record (the rules are `src/components/verify/watchman.js`, copied from
`mjm-ai-system/nursery_ops/watchman_report.js`: change one, change the
other). A night is raised once it is over, from `MM_VERIFY_FROM` on, a night
nobody checked in included; Verify writes `mata_malam_night_checks`
(`shared/RUN_ME_mata_malam_fc_verify.sql` in the office repository) and the
night leaves. **The layout follows the count** (`SECTION_COUNT`,
`lastSpan`): an odd number of sections puts the last across the full width,
an even number makes equal boxes, so a fourth section turns the board into
four equal boxes by changing that one number.
`tests/fc_verifies_the_mata_malam_night.cjs`.

## A track that dropped rough fixes picks up again

*"why the route still record like this even tho the phone screen doesnt
off"*: 108 m over 3 fixes, one straight line across a walked plot. The
screen was on and fixes were arriving; `addFix` in
`modules/maintenance/track/track.js` was throwing them away. A step over
120 m from the last KEPT point was a "jump", so after a run of fixes too
rough to keep (worse than ±60 m) the walker was more than 120 m on and every
later fix was a jump too: the last kept point never moved again, for the
rest of the walk. The allowance now grows with the time since the last kept
point at a brisk walk (`maxStepAfter`, 3 m/s, never under 120 m), so a wild
fix seconds after a good one is still dropped and a walker who kept walking
is not. Both recorders (the worker row and the FC track map) use it. A
resume after a pause now draws straight across the paused minutes rather
than freezing. `tests/a_track_keeps_growing_after_dropped_fixes.cjs`.

**And a watch that goes quiet with the screen on is restarted.** *"i want
all record like this. dont become 1 straight line"*. A `watchPosition` can
stop answering while the page is on screen (after coming back from another
app, notably on iOS Safari) and nothing reports it. `src/lib/keepWatching.js`
re-arms it when the page comes back into view and when no position has
arrived for 20 s with the page visible; both recorders go through it, and
`tests/a_quiet_gps_watch_is_restarted.cjs` forbids a bare `watchPosition` in
either. What no web page can do is get positions while it is NOT on screen.

## A phone that keeps the app open updates itself

*"可以直接FC开电话就是最新版本吗， 要不让Fc每次要一直刷新"*. Opening the app
fresh always got the live build (sw.js is network first for HTML); a phone
that only sends it to the background did not. `src/lib/appUpdate.js`
(started in `main.jsx`) reads index.html past every cache when the page comes
back into view and every 10 minutes, and compares its main script name
(`assets/app-<hash>.js`) with the one running. A new build reloads the page
ONLY when nothing would be lost: no box has the focus, no window covers most
of the screen, no walk is parked (`mjm.fc.track`, `mjm.worker.track`).
Otherwise a small bar says a new version is ready, and the reload happens by
itself the next time the page comes back idle. No signal changes nothing.
`tests/the_app_updates_itself.cjs` (needs `DIST=` a built app).

## One bar of signal is not no signal

UNN2, Dec 2026: the guard could not open the Worker Portal all night, so he
could not reach Mata Malam. With NO signal it opened, because every request
fails at once and the phone copy answers. With ONE BAR every request hangs,
and three things waited on it for ever:

- **the HTML in `public/sw.js`**: network first, and now with a limit
  (`HTML_WAIT_MS`, 4 s). Past it the shell kept on the phone answers; the
  network still refreshes the cache when it does answer, and
  `appUpdate.js` reloads onto the live build once there is a line again.
  Still network FIRST, which is the property the stale-shell incident made
  load-bearing.
- **the Google font stylesheet in `app.html`**: a stylesheet in the head is
  render blocking and the module script waits for it. It loads with
  `media="print"` and switches on `onload`.
- **the worker check** (`WorkerAuthContext.jsx`): a worker known to this
  phone is drawn at once (`setLoading(false)` beside `setIdentity(known)`),
  and the answer still signs out a worker the office has closed.

`tests/the_worker_portal_opens_on_one_bar.cjs` makes every request hang and
needs the portal up within 12 s (`DIST=` a built app); the old build shows
nothing.

## The map works with no signal: the nursery picture is kept ahead

*"Worker Portal 没有line就不能跑地图"*. With no signal the map opened and
Start recorded, but the picture was grey: a satellite tile was kept only
once somebody had looked at that ground WITH signal, and the map waited at
zoom 5 over Malaysia until Find Me. `track/tilePrefetch.js` keeps every
tile of the site outlines this phone may see (`loadSiteBoundaries`: a
worker his own nurseries, a Field Conductor all), zoom 15 to 19, while
there is signal, in the background, at most once every 12 hours, skipping
tiles already kept (`hasTile`, which does not touch the LRU). The Worker
Portal list calls it by a dynamic import (no Leaflet in the list); the FC
map calls it on open. The map now goes to the phone on its first fix, once.
Ground outside an outline is still only what was viewed with signal.
`tests/the_map_works_with_no_signal.cjs`. Nothing to run in the database.

## A culling case switched off on Case Automate greys its button

The office can switch each automatic NELOS title Active / Inactive on Case
Control, Case Automate (`mjm-ai-system/shared/RUN_ME_nelos_auto_on_off.sql`).
The database refuses a case under an Inactive title (`NELOS_AUTO_OFF`); the
Culling Calculator reads the switches (`src/modules/palms/cullingSwitches.js`,
failing open, the last answer kept for no signal), greys the drone, auditor or
HQ button whose title is off and says why (`cull.autoOff`).
`tests/a_switched_off_case_greys_the_button.cjs`.

## The Mata Malam alert screen and the push

`/#/alert/:id` (`components/MmAlert.jsx`) is outside Protected: a worker
(PIN token) and a staff account both open it. A red circle with the nursery;
an FC/AFC sees OK, everybody else "Menunggu FC…"; green "✓ name: OK" once
answered. It rings in the page while open. `MmAlertWatcher` (outside the
routes) opens it on a push message or a still-open alert, refreshes the
subscription, and offers "Hidupkan amaran" to anybody the database lists.
`public/sw.js` shows every push (one notification per alert, tag
`mm<id>`). The rules are in the office repo,
`shared/RUN_ME_mata_malam_alert.sql`; `src/lib/mmPush.js` holds the public
push key. An iPhone receives only from the Home Screen.

## A DO keyed by hand asks about seals waiting for a DO

Dec 2026: twelve DOs (DO-HJBX2402/04/05, DO-3W6XJ902, DO-Z680X703 ...) went
out with NO `seal_ranges`, minutes after their seals were scanned, so the
scans stayed "with customer" in Seal Manage for ever. A Scan screen DO
cannot do that (it refuses with no seal of its own), so they were keyed by
hand on the DO page, which carries no seals. Two changes:

- **The DO page asks first** (`countSealsWaitingForDO` in `do/data.js`):
  an order with scanned seals on no DO raises a dialog, *Go to Scan* or
  *Key in anyway (no seals)*. No line or a refusal asks nothing.
- **`withSeals` no longer waits for `sealFeatureLive()`**: the seal column
  has been in the database since Oct 2026, and a phone with no cached
  allocations (new, cleared, storage full) issued its DO with no seals.

The old twelve were left as they are (the office's choice).
`tests/a_do_keyed_by_hand_asks_about_waiting_seals.cjs`.

## A queued DO is never lost in silence

DO-2MAYA301 (14 Dec) and the 16 Dec DO-GWVRZ106 were shared on WhatsApp and
never reached the system: no DO, no photo, no signature, and no retry ever
asked for them. Saved with no line, a DO goes on a queue in localStorage
(`mjm.do.queue.v1`) WITH its photo and signature, and `writeDOQueue`
swallowed a refusal, so on a phone whose five megabytes PALMS and the caches
had filled, the screen said "saved offline" over a DO stored nowhere. The
outbox (`src/lib/outbox.js`) lives in IndexedDB for exactly this reason.

- `writeDOQueue` answers whether the write landed.
- `queueDO`: if the DO will not fit with its pictures, the pictures go to
  IndexedDB (`mjm_do_images`, `_setAside`) and the DO stays on the queue
  marked `imagesAside`; the flush takes them back (`_takeAside`) and drops
  them once sent. If IndexedDB refuses too, the DO is still sent, marked
  `imagesLost`.
- If not even the DO fits, `queueDO` THROWS `DO_QUEUE_FULL`, `persistDO`
  passes it on and the form stays open with its signature: Save again with a
  line. Never "saved offline" over nothing.
- The WhatsApp text of a queued DO says its number may change: the number
  on the form is a preview, and the database gave DO-GWVRZ106 to the
  17 Dec DO while the 16 Dec one was lost.

`tests/a_queued_do_is_never_lost.cjs` (12 of 21 fail on the previous code).

## A DO that never reached the system gives its seals back

Issue DO marks the phone's seals as on a DO (`markSealsOnDO`) before the DO is
sent, and that list only ever grew. 2MAYA3 (14 Dec 2026) had its queued DO
lost to a full phone, so three days later the scan screen read 0 / 70 over a
log of 70 and Issue DO was greyed out for good. `settleSealsOnDO` in
`store.js` is the server answering: run from `markServerDOSeals` only when NO
DO of the order is queued on the phone, it takes a seal off the list unless
the server rows put it on a DO, a DO's `seal_ranges` holds it, or it is still
in the scan outbox. Any read that fails moves nothing.
`tests/a_lost_do_gives_its_seals_back.cjs` (9 fail on the previous code).

## A GDA is signed off the scan screen

A Goods Delivery Acknowledgment (office tab 5, `mjm-ai-system/CLAUDE.md`
has the whole of it) is a DO shortage supplied later. `src/modules/scan/gda.js`
reads the open ones by AL (`loadOpenGDAs`, cached); a card whose AL carries
one stays on the list with a GDA badge, the order may take that many more
seals (`gdaRoom` beside `orderRoomLeft`), and **Sign GDA** opens `GdaModal`:
exactly the GDA quantity of this phone own seals, a car plate photo and the
customer signature, through `gda_sign`. **Signing needs no line**: the
signature and photo go on the outbox (`GDA_JOB`) and `flushScanRecords`
sends them after the scans queued before them (the scans must land first,
because `gda_sign` files them under the GDA number). A GDA waiting is kept
off the open list (`mjm.gda.pending.v1`); already signed counts as sent, a
deleted GDA is dropped, any other refusal is kept and tried again. Issue DO is not
offered for those seals on a collected order. Nothing else happens.
`tests/a_gda_is_signed_after_the_scan.cjs`.
