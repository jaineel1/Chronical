# The claude.ai build

Chronicle published as a claude.ai artifact and opened inside Claude. It is the same game as the site and the
Windows app, with three additions: Ask Claude on every hand-off, a home screen that is a conversation with Claude
(spoken or typed) beside tiles of the day, and the save in your Claude account. This is the owner's guide.

## First run

1. Publish it: `npm run artifact`, then publish `dist-artifact/site` as an artifact with the capabilities
   `sample`, `db`, `user`, `dictation`, `tts` and `desktop`.
2. Open it signed in to claude.ai. On the welcome screen, *Bring in a backup file* takes the backup you
   exported elsewhere (Vault, Data, Export backup in the site or the Windows app). The restored game replaces
   whatever is in this browser and, on the next save, the copy in your Claude account. To start fresh instead,
   begin the Origin Sheet as usual.
3. The first time the page asks Claude, Claude asks you to allow it. Allow it. The first time you press Speak,
   allow the microphone.
4. The top bar says *Saved to Claude* once the game is kept in your account, and *Local first* until then. The
   save runs when the page opens, a few seconds after each change, and when the page goes out of view. Open the
   page on another device and the game comes back by itself.

GitHub sync does not run inside this page, and file downloads may not work there either; to carry a game out
of it, use Copy backup (see "On your phone" below).

## On your phone

**How the game gets there.** Open the same artifact on your phone (the Claude app, or claude.ai in the phone's
browser), signed in to the same Claude account. The page reads the save in your account before it shows
anything: you see *Loading your game from your Claude account*, then your game, with nothing to tap. The welcome
screen appears only when your account holds no game yet. The same happens on a laptop whose browser storage was
cleared.

If a demo or a half-finished Origin Sheet is sitting in that browser and your account holds a real game, the
real game replaces it. A real game already in the browser is shown at once and merged with your account's copy
row by row.

**When the account does not answer.** If the save cannot be read, or the page has heard nothing back after 10
seconds, it says so: *Your game could not be loaded from your Claude account*, with *Try again*. Nothing changes
on either side. *Go on without it* opens the welcome screen anyway; use it only when your account holds no game,
because a game started there cannot be joined with the one in your account later (and a backup brought in there
replaces it at the next save).

**Both ways.** A change on either device is saved a few seconds after you make it, and when the page goes out
of view. The other device picks it up when it next opens or reloads the page, or after its own next change.
Changes to different things on both devices, made before either reloads, are both kept.

**What does not work on the phone.** The Claude mobile apps and Safari (also Firefox) have no dictation and no
Claude voice, so *Speak* and *Hey Claude* are absent; the console says "No microphone in this view". Type instead
(the phone keyboard's own dictation works in the text box). Asking Claude works the same, and where the browser
has a voice of its own the answers can be read aloud in it (*Spoken replies*; the press on Send lets it start).

**"Two different games".** If the phone held a game of its own and your account holds another, the save stops
and says so. In Vault, Data, *Use the save in my Claude account* (two steps) replaces this browser's game with
the one in your account; nothing in your account changes. To keep the phone's game instead, use Copy backup on
the phone and then Paste a backup on the same phone: a pasted backup replaces the game in your account at the
next save.

**Moving a game to or from the standalone apps.** The iPhone and Windows apps sync through GitHub and cannot see
your Claude save, and this page cannot reach GitHub. Copy and paste is the bridge, both ways:

1. In the app that holds the game: Vault, Data, *Copy backup*. If the clipboard refuses, the backup text is shown
   in a box; select all of it and copy it yourself. The API key is never in it.
2. In the other one: Vault, Data, *Paste a backup*, paste, *Bring in this backup*, then confirm *Replace
   everything*. On a fresh install, the welcome screen has *Paste a backup* too.
3. The pasted game replaces what was there. In the Claude page it then replaces the save in your account at the
   next save, and your other devices get it from there. A backup from a newer version of Chronicle is refused
   ("Update this device first"); an older one is brought up to date as it comes in.

The two sides do not stay in step by themselves: copy again whenever you switch.

**Update the standalone build first.** Before you paste a game from this page into the Windows app, the iPhone
app or the website, update that build to this version. An older build reads the game, but it shows promises as
ordinary quests and drops them when it accepts a night's letter.

## The home screen

Tiles first: what is on now and next, your level, today's routines (the setup while there are no routines or
goals), the pillars, your numbers, promises and quests, and what Claude knows. Each tile opens its detail. The
pill at the top opens the conversation; on a wide screen the conversation stands beside the tiles. The menu next
to the pill has *Start fresh* (see "Proposals"). Morning moves to `#/morning`.

## Talking to it

Type in the box (*Talk or type to Claude*), or use the microphone. Three ways to use the microphone:

- **A conversation (Hands-free on, the default where the browser has a voice).** Press the microphone (or Space
  anywhere that is not a text field). It stays open: say something, and 1.4 seconds of quiet sends it (a short
  tone says it was taken). Listening goes on while Claude thinks and answers; the answer is spoken in the
  device's own voice, sentence by sentence as it is written, and a second tone says Claude listens again. Say
  "stop" (or wait, hold on, never mind) while it speaks to cut it off, "Hey Claude, ..." to cut in with something
  new, and "goodbye", "that's all" or "stop listening" (or press again, or *End conversation*) to end. What the
  microphone hears while the device voice speaks, and for 0.6 seconds after, is taken as its echo and dropped.
- **Talk (Hands-free off).** One press, one thing: a pause sends it and closes the microphone, and the answer is
  spoken in Claude's voice if *Spoken replies* is on.
- **Hey Claude.** Press *Hey Claude*. The microphone stays open, for up to 60 minutes while the page is in
  view, and only what follows the phrase "Hey Claude" at the start of something you say is taken. Answers are
  spoken in the device's voice where it works, and shown otherwise. Listening stops when the page goes out of
  view; press the button again to reopen it.

Why two voices: the platform does not speak while its microphone is open, so whatever keeps the microphone open
answers with the browser's own voice (`speechSynthesis`). Whether that voice works inside this page differs by
device; the settings (the sliders button beside the conversation, row *Device voice*) say what was seen: "works in
this page", "did not start in this page" (answers are then shown, not spoken), or not checked yet (it is checked
at the first press or tap anywhere). *Device voice* has a picker when there is more than one English voice;
*Sounds* turns the tones off. A spoken answer stops at about 900 characters ("The rest is on screen"), and code
and tables are not read ("The details are on screen").

**Clear chat** (in the settings and in the menu beside the pill, after a second press) starts the talk on screen
and what goes to Claude empty again, on every device. Nothing logged is undone, changes waiting for a yes stay,
and the words stay in today's notes for tonight's letter, after a line "[talk cleared 21:40]".

Dictation exists only in Chromium tabs and the Claude desktop app. It does not exist in Safari, Firefox or the
Claude mobile apps; there the console says so, and typing works the same. The microphone can only be opened by
your own press or key; nothing opens it for you.

**Cutting in.** You never wait for an answer. Say or type something while Claude is answering and the answer
stops where it is, stays in the talk marked as cut off, and Claude answers the new line with the whole talk in
view; tools that already ran stay applied. *Stop* (or Esc, from anywhere) stops the answer, the voice and
tonight's letter. Tonight's letter is the one thing a new line does not cut: while it is being written, what you
say is held ("Sending this when tonight's letter is in") and sent once the letter is in.

## The six shelves

Under each thing you said, the console shows what was kept and on which shelf.

| Shelf | What goes there | Where to look and edit |
| --- | --- | --- |
| Today's log | Numbers (sleep, weight, mood...), routines done or not, meals with Claude's estimate, notes, quests ticked | Campfire, or Edit, Past days |
| Mind web | Lasting facts about your life and the links between them | `/web` (Open the mind web on the console) |
| Day plan | Time blocks for a day (today, tomorrow, up to 14 days ahead) and the promises you made for it | `/now` for today; the console's Now tile |
| People | Contact with someone already in your people | People |
| The game | Changes you said yes to: routines, goals and milestones, the timetable, daily targets, the State of Me, a new person, a skill rank, a sub-stat level, a fresh start | The routines, goals and skills editors; targets in Vault, Settings; people in People |
| Screen | A screen opened, or a pillar brought into view | Nothing is kept; it only moves you |

Today's log, the mind web and the day plan (with its promises) are written at once; you can change them
afterwards. The whole talk is also kept as one note on the day, so tonight's letter reads it and nothing needs
repeating at the Campfire.

## Promises

When you say you will do something on a day ("I'll send the proposal Friday"), Claude writes it as a promise on
that day. A promise is a quest marked as yours, not the letter's: the Morning screen shows it under *Promised*,
apart from *Today's quests*, with earlier ones still open marked with the day they were due. Tick it there, or
tell Claude it is done. Tonight's prompt lists promises on their own line, so "2 of 3 done" stays about the
letter's quests, and Claude brings up open and late promises until they are done or you drop them. A new night's
letter keeps them.

## Proposals

Anything that changes the game itself is only proposed: routines, goals and milestones, the timetable, daily
targets, the State of Me, skill ranks and sub-stat levels, someone new in your people, and a fresh start.
Proposals wait, numbered, under *Waiting for your yes* until you answer. Say yes (or which ones you mean) in your
next message, or press *Apply* (*Apply all* when there are several); say no or press *Drop* to clear them. A yes in the same message as the proposal does not count: Claude has to ask
first. Proposals live in the open page: reloading it, or the day turning over at the rollover hour, clears them.
Someone you mention who is not in your people is proposed as a new person, not added on the spot.

**Start fresh** archives every routine and parks every active goal; logs, letters, stats and the talk stay, and
both can be restored from the editors. Claude proposes it when you say you want to start over, or you run it
from the menu beside the pill (it asks once). Afterwards the old routines and goals are history: the console's
prompt lists them as not current, and it and tonight's prompt leave their mind-web entries out and mark a State
of Me written before the fresh start as describing the old setup.

## Potential

The *Potential* section shows each pillar 90 days from today along two straight lines: one at the pace of
the last 14 days (days without a closed log count as zero), one with every scheduled routine done. It is
arithmetic on the game's own rules, not a prediction. Claude's nightly adjustments (−3 to +3) can move a pillar
past either line.

## Cost and speed

Every line you say or type is a call to Opus that reads the whole game again. A line that files things uses
tools, which takes several rounds: expect anything from several seconds to over a minute. *Thinking: quick*
answers sooner; *Thinking: deep* thinks longer before it answers. *Stop* cancels an answer in progress. All of
it runs on your own Claude account.

## Privacy in wake mode

While the microphone is open in *Hey Claude* mode, everything said near it is transcribed by Anthropic's
speech-to-text, not only what follows the phrase. The page ignores whatever does not follow the phrase: it is
not sent to Claude and not kept. Close the microphone when you do not want the room transcribed.

## Troubleshooting

- **"Claude is not on this page".** The page is open outside claude.ai or you are signed out. Open it on
  claude.ai, signed in, and reload.
- **"No microphone in this view".** The browser or app has no dictation (see above). Type instead.
- **"This view cannot run commands: talk only".** Claude can answer but cannot file anything here. Log at the
  Campfire.
- **"Claude is at its limit for now".** Your account's limit was reached. Wait, or copy the prompt instead.
- **Not saved to Claude: "This browser holds another player's game".** Someone else's game was last saved
  from this browser. Nothing of theirs was sent to your account, and nothing of yours was changed. Reset it in
  Vault, Data: your save then comes back by itself (or bring in your backup file instead).
- **Not saved to Claude: "two different games".** This browser and your Claude save hold games started on
  different days, and nothing says which to keep. Nothing was changed on either side. In Vault, Data, *Use the
  save in my Claude account*; or bring in the backup of the one to keep (Import backup or Paste a backup); it
  then replaces the other.
- **"Your game could not be loaded from your Claude account".** The save could not be read when the page
  opened, or nothing came back in 10 seconds. Press *Try again*. Nothing was changed.
- **Not saved to Claude: "written by a newer version".** Another device runs a newer build. Reload this page
  to get it.
- **Not saved to Claude: "missing a part" or "not readable".** Another device was saving at the same moment.
  Nothing was changed; the next save (after your next change, or when you reopen the page) tries again.
