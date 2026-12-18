# Meal estimator sidecar

Estimates meal macros using the Codex, Claude, and Grok CLIs you already pay a
monthly fee for, instead of a metered API key.

## You are not paying per token

The CLIs run on your subscription login, not an API key. Every API key variable
is deleted from the environment before a CLI starts, so there is no path by
which this falls back to metered billing: a CLI that is not logged in fails, it
does not charge you. The startup log states which mode it is in.

The CLIs still print a `total_cost_usd` on every call. On a subscription that is
a **list-price equivalent**, not a charge — Claude labels it `costBasis: list`.
Read it as how much of your monthly allowance a call consumes, not as money.

## Why it is separate from the app

The tracker runs in a container on Linux. The CLIs are installed on your own
machine and signed in as you, so the container cannot call them. This service
sits beside the CLIs, and the app asks it over the tailnet.

Your CLI credentials never leave this machine. The app only ever sees a meal
description going out and macros coming back.

The app already speaks this protocol: it is the `GROK_GATEWAY_URL` path, which
POSTs `{"description": "..."}` with a bearer token and expects the estimate back.
A meal request with `"stream": true` is answered as
`application/x-ndjson`: one line `{"type":"partial","provider":"codex","estimate":{...}}`
per estimator as it answers, and `{"type":"missed","provider":"grok","detail":"timed out after 130 s"}`
for each one asked that gave nothing, with its reason, then
`{"type":"done","provider":"average","estimate":{...}}`
or `{"type":"error","error":"No estimate available.","detail":"..."}`. The form
shows each missed line under the answers, so a provider that keeps failing
says why even when the others answered. An app from before that line skips it. The
status is sent before anyone answers, so a failure is in the last line, not the
status. Without the flag, a meal gets one JSON body as before, so an app from
before streaming still works. Whichever way, a caller that hangs up stops every
CLI still running for it.
A meal the two of you shared adds `"dishes": true`, and its description is
JSON with the meal and how the phone cut it into dishes:
`{"mealDescription":"pizza, salad and wine","dishes":["pizza","salad","wine"]}`.
The answer is the same estimate with a `dishes` list, each dish an estimate of
its own with its own working and confidence, and the totals are the dishes
added up. The estimator keeps the phone's cut unless a dish is plainly two,
such as "burger fries" written with only a space, or two are plainly one.
"with" is not a separator, and a Chinese dish is not cut into its ingredients. An
estimator from before dishes ignores the flag and answers for the whole meal,
which the app takes as one dish.
A reply's description is JSON with the meal, `previousEstimate` (the average
on the form) and the replies. The app also sends `"previousEstimates"`, each
estimator's own last answer by name, while the form still shows that average
as it came, and each estimator then continues from its own answer in place of
the average. Given the same average, all three applied the same correction to
it and came back with the same figures, so a reply's average was one answer
three times. Once a figure or the assumptions are edited by hand, the app
sends none, and every estimator starts from the edited average. An estimator
from before this ignores the field. A request may be up to 128,000 characters,
and 8,000,616 more when it carries photos.
A meal may carry photos: `"images":[{"type":"image/jpeg","data":"<base64>"}]`,
from one to six, each a JPEG of at most 1 MB (`PHOTO_LIMIT` and
`PHOTO_BYTES` in `config.mjs`), checked by its first bytes as well as its
label. Anything else is refused with a 400 before a CLI starts, and so is a
workout with photos. Each photo is written to a folder of its own for that
estimate, which is removed once every CLI asked has exited. Codex is given
each by its path with `--image`, placed among its other flags: `--image`
takes every value after it, and one right before the prompt read the prompt
as one more photo. Claude is given them on stdin, as one stream-json user
message holding an image block for each photo and then the words. The CLI
has no flag for an image, and stream-json input needs stream-json output
and `--verbose`, so the answer is read from the result line that ends it.
Grok is given them in a prompt file, `--prompt-file`, in place of `-p`: a
JSON array of Agent Client Protocol content blocks, an image block
(`{"type":"image","mimeType":"image/jpeg","data":"<base64>"}`) for each
photo and then a text block with the words, written beside the photos. The
CLI has no image flag, and reads a prompt file as content blocks only when
its name ends in `.json`; that is not in its documentation, and was seen in
Grok 1.0.70, 1.0.92 and 1.0.94. The same blocks fit `--prompt-json`, but on
the command line six photos would pass Linux's 128 KB limit on one argument.
A meal with photos asks everyone who can see them at once, as a complex
meal does, shares no source records, and is never cached. The answer says
how many photos were taken in an `X-Athx-Photos` header, on the stream or
on the one body. An app that sent photos does not use an answer without
it, since an estimator from before photos ignores them and estimates the
words alone. The instructions count a food seen in several photos once, as
many of it as any one photo or the words show, and read a menu or receipt
for what each dish is and any calories it prints, never as food eaten.
Workout drafts use the same authenticated service and provider fallback with
`{"task":"workout","description":"Deadlift 1 x 2 at 185 lb","athletes":["hippos"],"weightUnit":"lb"}`.
They return editable workout fields instead of meal macros. Numbers joined by x
read by position, in each athlete's own order. Hippos's two are reps x weight
(`5x165` is one set of 5 reps at 165) and three are sets x reps x weight
(`3x5x135`); Gators's two are weight x reps (`165x5`) and three are weight x
sets x reps (`135x3x5`). Work named for Gators, or with `athletes` only
`gators`, is in Gators's order; all other work, shared work included, is in
Hippos's. A weight given apart from the x (`1 x 2 at 185 lb`) makes the pair
sets x reps, and a weight unit marks its number as the weight wherever it sits
(`60 kg x 8`). Size overrides order: no more than 30 reps or 10 sets when
another reading stays within both, and a number above 45 is the weight, which
is then the largest number with the rest in written order (`70x4` is 4 reps at
70; `30x7x8` is 7 sets of 8 at 30; `4x20x15` is unchanged for Hippos). On
Deadlift, Back squat, Front squat, Bench press and Incline bench press the
weight is the largest number and never under an empty bar (45 lb, 20 kg);
a pair with both under it is sets x reps with no weight (`deadlift 3x5`).
Once a unit or size shows one athlete's work is in the other's order, the rest
of that work follows. Pull-up, Push-up, Dip and Burpee are unweighted unless a
weight is stated, so `pull-ups 3x8` is 3 sets of 8 at 0 kg for either
athlete. A unit stated for the session (`all kg`)
replaces `weightUnit` for weights without one. All returned
weights are kg, and unreported numbers are null. Each athlete's side of a lift has a `detail` list: every set in order when
the sets differed, empty when they were all the same. A request may add
`bodyweightKg`, each selected athlete's weight in kg on the session's day (`{}`
when none is known), which goes to the CLIs with the description. The draft then
carries `burn`, each athlete's whole kcal or null: a burn the description states,
from a watch or a machine, otherwise MET x 3.5 x kg / 200 per minute over the work
described, and null for an athlete with neither. An app from before burns never
sends `bodyweightKg` and gets no `burn`; an estimator from before ignores it, and
the app keeps its own estimate. A session edited after AI gave its burn asks again
with `{"task":"burn","athletes":["hippos"],"workouts":{"hippos":{...}},"bodyweightKg":{"hippos":82}}`,
each selected athlete's workout as logged (category, seconds, segments, lifts,
capHit, title and notes) and, while the app still holds it, the `description`
that filled it. The workout is what was done and wins over the description,
which only tells effort and any burn a device measured; an earlier MET working
in the notes is never reused. It answers `{"burn":{"hippos":310,"gators":null},"assumptions":"..."}`.
An estimator from before refuses the task, and the app drops the out-of-date
figure for its own estimate. No metered API fallback is
used for workouts. Deploy the app and estimator images together; the estimator
image includes `workout.mjs`. An app from before `detail` turns away every
workout this estimator drafts, while the current app still reads an older
estimator's drafts.

## Setup

```sh
cp estimator/.env.example estimator/.env
# set ESTIMATOR_TOKEN to something long and random, and ESTIMATOR_HOST to this
# machine's tailnet IP so the container can reach it
node estimator/server.mjs
```

Then set these on the Portainer stack:

```
GROK_GATEWAY_URL=http://<this machine's tailnet IP>:8787
GROK_GATEWAY_TOKEN=<the same token>
```

Plain HTTP is accepted for private and tailnet addresses, because the tailnet
already encrypts the hop. Public hosts still have to be HTTPS.

Check it from the app: **Setup → Meal estimates → Test**. It reports whether the
estimator is reachable and which providers it will try, so "configured" and
"actually answering" are not confused.

### Start it automatically

```powershell
powershell -ExecutionPolicy Bypass -File estimator\install-windows.ps1
```

Registers a Scheduled Task that runs at logon as you, restarts on failure, and
survives being on battery. Remove it with `-Uninstall`. It refuses to install
until `.env` exists with a real token.

## Configuration

Everything can go in `estimator/.env`; a real environment variable overrides it.

| Variable | Default | Meaning |
| --- | --- | --- |
| `ESTIMATOR_TOKEN` | — | Required, 16+ characters. Must match `GROK_GATEWAY_TOKEN`. |
| `ESTIMATOR_HOST` | `127.0.0.1` | Bind address. Your tailnet IP for the container to reach it. |
| `ESTIMATOR_PORT` | `8787` | Port. |
| `ESTIMATOR_ORDER` | `codex,claude,grok` | Providers to ask: all at once for a complex meal, in this order otherwise. |
| `CODEX_BIN` / `CLAUDE_BIN` / `GROK_BIN` | auto | Found in the usual install paths; set to override. |
| `CLAUDE_MODEL` | `claude-haiku-5-5` | See the warning below. |
| `ESTIMATOR_BUDGET_MS` | `56000` | Total time for all providers when the caller does not set one. |
| `ESTIMATOR_TIMEOUT_MS` | `49000` | Cap for any one provider. |
| `ESTIMATOR_RESERVE_MS` | `12600` | Time held back so the fallback still gets a turn. |

`GET /health` (bearer token required) reports the order without running an
estimate. When Claude is in it, it also reports `claudeLoginExpiresAt`: the
`loginExpiresAt` that `claude auth status` gives for the stored sign-in, or
null when there is none on record (a `CLAUDE_CODE_OAUTH_TOKEN` login, or none
at all). That check asks no model, and its answer is kept for 15 minutes. The
app warns ahead of that time: see [Meal estimates](../athx-tracker/docs/meal-estimates.md#when-claudes-sign-in-runs-out).

## Provider order

A complex meal, one that links a page or lists three or more items, asks
Codex, Claude and Grok at once, each with all of the time the caller allowed
to look a named product up, so the wait is the slowest answer rather than the
sum of them. A simple
meal goes in order, Codex, then Claude, then Grok, and a sure first answer, a
looked-up label or reference values, ends it. If that first answer is unsure,
everyone left is asked at once.

A complex meal waits for every provider, since Grok's search is the slow one.
A simple meal's fallback still stops when one of them finds a label.

Every answer counts, except that when two or more found the label (high
confidence), an answer that could not find the product (low) is left out.
The answers are averaged by weight, Codex 40, Claude 35 and Grok 25, each
multiplied by its confidence: a label counts double, a reference value
(medium) as it is, and a low answer half. So three answers on the same
footing share 40%, 35% and 25%, and otherwise share moves to the surer ones:
Codex low beside two mediums gives Codex 25%, Claude 44% and Grok 31%. The
shares are worked out again over whoever answered. A 0 beside real figures is
left out of that figure's average. The meal then says "Averaged across
estimators", and its assumptions give each one's share, figures and working.
A shared meal is averaged dish by dish, each dish with the dish in the same
place in the other answers and each answer by its confidence for that dish,
so only answers that split it into as many dishes as the one that counts for
most are averaged; one split another way is left out, and the meal's
assumptions say so. The app's answer box applies the same rule to the weights
saved on the phone. Each answer also carries `intake`, the meal's sodium,
sugar, caffeine, fruit and vegetables, kept for trends and not shown
(`intake.mjs`, and the app's `docs/meal-estimates.md`). It is averaged with
the same shares, except that a 0 counts, and a shared meal's is its dishes
added up. It never moves confidence, and a figure that does not read is
dropped without the answer. A CLI that is not
installed or not signed in fails immediately and is not counted, and the
form says which one and why. A meal click allows 130 s. In order, the first
provider gets up to 90 s and 40 s is held back for a simple meal's fallback.
Asked together, nobody is after them, so each may use all 130 s: the 90 s cap
could cut Grok's search off with 40 s of the click unused. The background
queue allows 210 s.

A workout goes in order too, and the first usable answer wins. Whoever is not last leaves a reserve of time. That is why
Grok does not lead: it takes about 32 s, and the fallback then has nothing
left. Claude on Haiku is the fast middle step, about 7 s. A workout click
allows the first provider its full 49 s cap and still holds the reserve.

Measured here, one estimate each:

| Provider | Model | Time | Allowance used (list-price equivalent) |
| --- | --- | --- | --- |
| Claude | `claude-haiku-5-5` | ~7 s | ~$0.0026 |
| Grok | `grok-4.7-build` | ~32 s | ~$0.0113 |
| Claude | `claude-opus-5-5` | ~8 s | ~$0.302 |

`ESTIMATOR_ORDER` overrides the order if you prefer a different one.

**Do not run Claude on Opus for this.** It is over a hundred times heavier than
Haiku for the same answer, and almost all of that is agent scaffolding sent on
every call. No money changes hands either way, but it will eat your plan limits
far faster, and hitting those is what actually stops you logging a meal.

## Could this run on the server instead?

Technically yes; in practice I would not, for three reasons.

**Credentials.** The CLIs authenticate as *you*, with full account access, not a
scope limited to meal estimates. Running them on the server means that login
living on `friend-server`, which is not your machine. Anyone with access to that
box could run agent sessions as you.

**Hardware.** That server has 3.8 GB of RAM and a disk already saturated — 54.7%
iowait when we looked, with another process stuck in uninterruptible sleep. The
CLI binaries are large, and each estimate spawns one.
That is a poor fit for the slowest part of that machine, and it would compete
with everything else on it.

**It buys little.** The only thing server-side execution fixes is needing your PC
awake. Everything else — cost, speed, privacy — is better where it is.

If you do want it independent of your desktop, the honest answer is an API key,
which is the metered billing you set out to avoid.

## When it is not running

The app falls back to manual entry. The estimate button greys out, Setup says so,
and a failed call reports that the estimator did not answer rather than blaming
your description. A failure does not spend one of the 60 daily estimates.

So your machine has to be awake for estimates. That is the trade for not paying
per call.

## Notes

- API keys are stripped before each CLI runs, so a stray `ANTHROPIC_API_KEY`
  cannot silently switch you to metered billing.
- The meal description is passed as data. A named brand, product, or restaurant
  item is looked up, and the assumptions should name the page the figures came
  from. An unbranded food still uses reference values. Every number is editable
  before saving, and editing one marks the meal as your own figures.
- Food is assumed to be from New York, in the US (products, chain menus,
  portion sizes) unless the description says otherwise.
- The assumptions go item by item, a blank line between each: the item and
  its own macros in brackets, such as `Chicken breast, 150 g cooked [248 kcal,
  47P, 0C, 5F]`, then how those figures were reached. Meal-wide notes, and the
  answer to a reply, come after the items. The items follow the description's
  order. Several dishes come back one item each, even "beef with broccoli" or
  a Chinese dish: the oil, sauce, coating and broth assumed for a dish stay
  in its item. An ingredient listed on its own still gets its own line.
- A meal may search the web and open a page, and nothing else. Codex gets live
  web search. Claude gets web search and page fetch, and Grok web search
  alone, which opens a page as well as searching, each for up to ten turns.
  Grok's page fetch is off by default, and where it is on, every page fetched
  costs another whole round of the model. A workout stays one turn
  with those tools off. Looking a product up in order has a 90s cap per
  provider, and a click holds 40s so a simple meal's fallback can search too.
  Providers asked together share no cap. The shorter cap still applies to
  workouts.
- Grok runs a meal at low reasoning effort. Each model in its built-in
  catalog starts at high, and every round of a lookup pays for that: one
  estimate with no tools took about 32 s, and a complex meal ran past the
  whole 130 s click. The effort is set with
  `GROK_CONFIG={"models":{"default_reasoning_effort":"low"}}`, which the CLI
  applies only when the model supports that level, so a model without it
  keeps its own rather than failing. A workout keeps the model's default.
- Grok also loads Claude Code's and Cursor's setup by default: CLAUDE.md and
  their rules, skills, MCP servers and hooks. It is started with
  `GROK_CLAUDE_*_ENABLED` and `GROK_CURSOR_*_ENABLED` set to `false` for
  rules, skills, agents, MCPs and hooks, and `GROK_MEMORY=0`, so none of that
  rides along and one meal leaves no notes for the next, as Codex and Claude
  are already kept off your config. It works in an empty folder,
  `athx-estimator-grok` in the temp directory: Grok takes the nearest `.git`
  above its folder as the project and scopes AGENTS.md, skills and git
  history to it, so run from a checkout it had the whole repository in scope.
  A real environment variable wins over any of these settings.
- A provider that runs out of time says what it last printed, such as
  `timed out after 130 s, last said: ...`, so a run still searching reads
  differently from one held up by a rate limit or a sign-in.
- A provider that exits with an error says why. For Claude that is read from
  its JSON envelope (`result`, else `errors`, plus `api_error_status`), such as
  `exit 1 OAuth token revoked · Please run /login (HTTP 401)`, because the reason
  comes after about 2 KB of timings and token counts. For Codex it is the last
  stderr line starting `ERROR: `, such as `exit 1 exceeded retry limit, last
  status: 429 Too Many Requests`, because that comes after its banner and the
  whole prompt.
- When the answer is not in a `structuredOutput` or `structured_output` field,
  it is read from the envelope's final text, `result` or `text`, after
  whatever was said on the way to it.
- A reply that would not validate counts as a failure and moves to the next
  provider, rather than reaching the app as a bad estimate.
- A name that ends in an item's figures in brackets, such as `Zorbly Oat Bar,
  1 bar (40 g) [190 kcal, 10P, 23C, 7F, 3 fiber]`, loses the brackets. Claude
  has named a whole meal with its first item line that way, more often with
  only a photo to name it from. A bracket without kcal stays (`plainName` in
  `settle.mjs`).

## Running it on the server instead

The estimator can run beside the app rather than on your machine, which is the
only way estimates work when your machine is asleep. `estimator/Dockerfile`
builds an image with the CLIs inside, and the compose stack runs it as a second
service. The app reaches it at `http://estimator:8787` over the compose network,
so there is no tailnet hop, no published port, and no firewall rule.

Sign each CLI in once; the logins persist in the `estimator-config` volume:

```sh
docker exec -it athx-estimator codex login --device-auth
docker exec -it athx-estimator claude
docker exec -it athx-estimator grok
```

Codex prints a one-time code and a link to open in your own browser. Claude and
Grok print a URL. The credentials are created in the container rather than
copied from anywhere. A Codex login on your laptop does not sign the container in.

Worth knowing before you do this: a CLI login grants full access to that account,
not something scoped to meal estimates, and whoever administers that host can
read the volume. That is a judgement about who you trust, not a technical one.

Backups are worth running in both places, because they answer different
questions. The estimator in the stack writes to a volume of its own every twelve
hours, which covers a bad delete, a bad deploy or a corrupt database, and runs
whether or not any laptop is awake. It does not cover losing the machine: a copy
on the server it is backing up cannot survive that server. The estimator on your
own machine is the one that does, so keep it configured and run it when you can.
Neither replaces the other.

## Source reuse and early answers

Meal CLIs now return structured nutrition bases alongside their normal answer:
exact identity, variety, region, serving amount/unit, per-serving nutrients,
source URL and a verbatim label excerpt. The sidecar scales each ingredient and
adds the meal/dishes in code. Label calories are preserved separately from macro
calories, including fiber and ethanol. Incomplete or malformed ingredient data
falls back to the existing validated estimate and is not cached.

For a complex meal without cached evidence, Claude (or the first installed
provider) gets an eight-second lookup head start. The others then receive those
sources and independently check identity, portions and missing ingredients.
They search when sources are absent or conflicting. A slow leader keeps running
while the others start; the request keeps its existing deadline. Simple meals
keep the configured provider order and fallback behavior.

Only complete label-backed evidence is persisted, after the sidecar independently
finds its verbatim excerpt on the public HTTPS source page. The excerpt must state
the serving, quantity and unit together (`2/3 cup (55g)` is 2/3 cup or 55 g,
not 2 g), and every figure, zeros included, beside its own nutrient name, read
in one direction throughout (`Protein 3g` or `3 g protein`), so transposed
figures or a saturated-fat line taken for total fat are not saved. Ethanol may be
left out when it is 0. A provider's own confidence is kept when it is lower than
its sources suggest, so a product it could not find stays low. Dynamic, blocked or
unverifiable pages are not cached. The check runs alongside estimates and never
blocks a partial answer. Source reads cannot target private addresses and have
a five-second deadline and a two-megabyte response limit.

The cache keeps at most 100 entries for seven days under
`$HOME/.athx/nutrition-sources.json` (`/config/.athx/` in Docker, so it survives
redeploys). `NUTRITION_CACHE_FILE` overrides the file location. Matching is
conservative: the exact full description, food notes and whole-meal/dish mode
must match. Changed products, serving sizes, regions and corrections miss the
cache; follow-ups always recheck their evidence. Reuse does not reset expiry.
No estimated or reference-only result is persisted as a verified label. If a
peer returns conflicting structured source or portion data, the entry is not
saved and an existing matching entry is invalidated.

The phone shows a **Use this estimate** action as soon as a provider answers.
It applies the answers received so far using the existing inclusion/weight
rules and stops the remaining calls. A shared meal accepts the latest available
dish breakdown. The answer is then editable and can be saved; later results
cannot overwrite it. Waiting still produces the full settled answer. A request
cancelled after a usable partial answer consumes one daily estimate, while a
cancellation before any usable answer returns the slot.

Actual latency still depends on source availability and provider response time;
these changes do not claim that one or several models have measured nutritional
accuracy. The tests cover source reuse, expiration, serving arithmetic and early
acceptance without spending model allowance.
