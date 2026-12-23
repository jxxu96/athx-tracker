# Log and Setup

- **Log** — everything logged, newest first and, inside a day, latest time of day
  first, filterable, with edit and delete, each session showing what it burned.
  Weigh-ins and energy check-ins are entries too, corrected where they stand:
  a check-in's level, timing, day and time, its timing following the time
  until one is tapped. It opens with the most
  recent entries and fetches the rest when you search or tap **Load all**.
  **Search log** matches meal and food names, workout titles, lifts and stations.
  The entry-type filter still applies. Offline, search covers entries on this
  device, and **Search older entries** retries when the connection returns.
  The Log draws a hundred entries at a time. Entries still waiting to send
  are marked as waiting. See [Without a connection](offline.md).
- **Setup** — event name and date, weekly session target, each
  athlete's bodyweight, height and birth year, their daily macro targets, their
  lift targets, and food notes. The bodyweight is what makes calories burned
  possible; without it that figure is withheld. A new bodyweight saved here is a
  weigh-in dated today, not a change to every day: see [Calories burned](figures.md#calories-burned). Height
  and birth year add resting energy, and the box under them shows it as you type.
  Height is in inches beside pounds and centimetres beside kilograms, and stored
  in centimetres. Changing a daily target keeps the old one as the target for
  every day up to yesterday, so a past day is judged against what it had.
  Lift targets are stored in kilograms like every other weight, and each is
  the rep max Progress measures that lift at, which Setup names beside it.
  Gators' default to a 175 lb split jerk and 135 lb overhead press for one,
  a 255 lb back squat for two and a 335 lb deadlift for three; Hippos has none
  until set, and a blank target is no target. A daily target of zero is no
  target too, and its box is empty and reads "Not set", as every other box
  with nothing in it does.
  Each athlete's targets are for the lifts Progress follows for them, so Hippos
  sets a push press where Gators sets an overhead press.
  Keyboard shortcuts are listed in Setup, grouped by where they work, on a
  computer only: a phone has no keyboard to press them on. The list
  is there to read: the keys are fixed, and the header switch still turns them
  on or off on a computer. ⌘E on a Mac, or Alt+E elsewhere, runs the estimator
  on the open form, Estimate macros on Meal and Fill workout with AI on
  Session, and it works with the cursor still in the description. ⌘S or Alt+S
  saves the open form, as Save meal or Save session would, from any field;
  while it is estimating or saving the keys do nothing, rather than open the
  browser's Save Page. Option on a Mac types accents and the Windows key
  belongs to the system, so neither is used.
  Setup is the gear at the right of the header, which leaves the bottom bar
  five tabs: Today, Session, Meal, Log and Progress. What is typed in Setup
  stays there on any other tab until it is saved or discarded, and the gear
  carries a dot meanwhile; a refresh, or a template saved from Meal, leaves it
  alone. The save bar sticks above the bottom bar, says whether anything is
  unsaved, and offers **Discard**, which reopens Setup from the settings as
  they are. The light and dark themes are set here, on each phone, and apply
  at once without Save; the browser's own bar takes the theme's background.

## The header

The days to go, Refresh, who you are logging for, the lb/kg switch, keyboard
shortcuts on a computer, and the Setup gear. Who you are logging for is kept
on each phone, since each of you carries your own: a phone opens on whoever
it last logged for, and on Hippos until it has chosen (`hooks/use-logging-for.ts`).
Each browser tab then keeps its own, so a meal for Gators started in a
second tab does not move one for Hippos in the first.

Every switch on a grey track (who you are logging for, lb/kg, the theme,
Fuel's range and presets, the calendar's Week or Month, a distance unit) marks
its choice with a pill that slides to the one tapped, carrying Hippos's or
Gators's ring with it in the header. The bottom bar draws a box around the
current tab's icon and name that slides the same way, and fades out while
Setup is open. With reduced motion set on the phone they move without sliding
(`components/slide-thumb.tsx`).

## Popups

Popups come in at the top, just under the header, so its switches stay in
reach while one is up: an estimate ready, a save kept on the phone, a
best the other of you set. The header's height is measured as it changes
(`--header-height`), since a narrow screen wraps it onto two rows. A swipe up sends one away, and so does a tap
anywhere on it but its buttons, which do what they say. A sideways drag is
neither and leaves it. The estimate popups stay until sent away and show a
close button too; the rest go on their own after a few seconds
(`components/popups.tsx`).
