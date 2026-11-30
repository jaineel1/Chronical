import { Link } from 'react-router';
import { isHosted } from '@/lib/claude/host';
import { Section, SectionHeader } from '@/ui/primitives';
import { VaultPage } from './VaultPage';

/** Night 1: the whole loop on one page, in the letter's voice. */
export function GuideScreen() {
  return (
    <VaultPage title="Guide" meta="Night 1">
      <SectionHeader title="How the loop works" note="two minutes a night" />
      <Section className="pb-2">
        <div className="letter">
          <p>
            <span className="drop">E</span>very night, sit at the Campfire. Tick the routines you did, log your weight, sleep, mood and screen time, and write
            one line about the day. Then press Send: Chronicle turns the night into one prompt and copies it.
          </p>
          <p>
            Paste that prompt into a new chat with Claude and wait for the reply. Copy the whole reply, come back, and paste it into the box under the
            button. In the morning there is a letter waiting, three quests for the day, the stat changes, and anything the game master noticed.
          </p>
          <p>
            Miss a routine and its shield covers you once a week. Miss again and you get a warning, never a penalty. The game is honest, not cruel.
          </p>
        </div>
      </Section>

      <SectionHeader title="Which model" />
      <Section className="pb-2">
        <div className="letter">
          <p>
            Use Haiku for the nightly log: it is quick, it is cheap, and a night is about 9,000 tokens. Use Sonnet for the bigger reads, the weekly review,
            the Origin Sheet, deep mode and skill ranks, where it pays to think longer. The button tells you which one each prompt was written for.
          </p>
        </div>
      </Section>

      <SectionHeader title="On your phone" />
      <Section className="pb-2">
        <div className="letter">
          <p>
            On iPhone, open Chronicle in Safari, tap Share, then Add to Home Screen. On Android, open it in Chrome, tap the menu, then Install app or Add to
            Home screen. It then opens like an app, full screen, and works offline.
          </p>
        </div>
      </Section>

      <SectionHeader title="Backups" />
      <Section className="gap-2 pb-2">
        <div className="letter">
          <p>
            Your whole game lives in this browser on this device. Once a week, export a backup from the Vault and keep the file somewhere else. Safari on
            iPhone can clear a site&apos;s data after seven days without a visit, so the Home Screen icon and the weekly backup both matter.
          </p>
        </div>
        <Link to="/vault/data" className="self-start no-underline">
          Open Data to export a backup
        </Link>
      </Section>

      {isHosted() ? <InClaude /> : null}

      <SectionHeader title="What stays here" />
      <Section className="pb-4">
        <div className="letter">
          {isHosted() ? (
            <p>
              This is the claude.ai build. Your game is kept in your Claude account, in a part of this page's store only you can read. When you talk to
              Claude, send a log or ask for a review, the prompt goes to Claude on your own account and the answer comes back here. GitHub sync does
              not run inside this page.
            </p>
          ) : null}
          <p>
            Everything you log stays on this device. Chronicle sends nothing anywhere on its own: the only thing that leaves is the text you copy and paste
            into Claude yourself. If you add an API key in Settings, the prompts you choose to send with it go to Anthropic directly from this browser, and
            nowhere else. Turn on Leave money out and your money answers never appear in a prompt.
          </p>
        </div>
      </Section>
    </VaultPage>
  );
}

/** The claude.ai build: the home screen, talking to Claude, what it writes, and where the microphone works. */
function InClaude() {
  return (
    <>
      <SectionHeader title="Talking to Claude" note="this page in Claude" />
      <Section className="pb-2">
        <div className="letter">
          <p>
            The home screen is a set of tiles: what is on now, your level, today&apos;s routines, the pillars, your numbers, promises and quests, and what
            Claude knows. Tap a tile for its detail. The pill at the top opens the conversation; on a wide screen it stands beside the tiles.
          </p>
          <p>
            Type to Claude in the box, or press Speak (or Space, anywhere outside a text field or button) and say one thing; a pause sends it. With Spoken
            replies on, the answer is read aloud. You never have to wait: say or type something while Claude is answering and the answer stops where
            it is, stays in the talk marked as cut off, and Claude answers the new line with the whole talk in view. Stop, or Esc, stops the answer,
            the voice and tonight&apos;s letter. While tonight&apos;s letter is being written, what you say is held and sent once the letter is in.
          </p>
          <p>
            Some things are written at once, and you can change them afterwards: today&apos;s log (numbers, routines, meals, notes, people you were in
            touch with, quests and promises done), the mind web, the plan for a day, and the promises you make for a day. A promise is kept on the day
            it is due, shows on the Morning screen apart from the letter&apos;s quests, and Claude brings it up until it is done.
          </p>
          <p>
            Changes to the game itself wait for your yes: routines, goals and milestones, the timetable, daily targets, the State of Me, skill ranks
            and sub-stat levels, someone new in your people, and starting fresh. They are listed and numbered under Waiting for your yes. Say yes in your next
            message, or name the ones you want, or press Apply; Drop clears them. Starting fresh archives every routine and parks every active goal;
            your logs, letters and stats stay. It is also in the menu beside the pill.
          </p>
        </div>
      </Section>

      <SectionHeader title="Hey Claude" />
      <Section className="pb-2">
        <div className="letter">
          <p>
            With Hands-free on (the setting beside the conversation), one press on the microphone starts a conversation: say something, pause, and it
            is sent; Claude answers aloud in the device&rsquo;s voice and listens again, with no second press. Say &ldquo;stop&rdquo; while it speaks to cut
            in, and &ldquo;goodbye&rdquo; or press again to end. With Hands-free off, each press takes one thing and the answer comes in Claude&rsquo;s voice.
          </p>
          <p>
            Press Hey Claude and the microphone stays open; only what you say after &ldquo;Hey Claude&rdquo; is taken, and answers are spoken in the
            device&rsquo;s voice where it works (the settings say whether it does), shown otherwise. One press lasts up to an hour. The page has to stay in
            view: switch away and listening stops, and you press the button again. Clear chat (in the settings and the menu beside the pill) starts the
            talk empty; the words stay in today&rsquo;s notes.
          </p>
          <p>
            The microphone is there in Chrome and other Chromium browsers, and in the Claude desktop app. The Claude mobile apps, Safari and Firefox
            have none; type instead, it works the same, and the answers can still be read aloud in the device&rsquo;s voice.
          </p>
        </div>
      </Section>

      <SectionHeader title="On another device" />
      <Section className="gap-2 pb-2">
        <div className="letter">
          <p>
            Open this page on a second device, signed in to the same Claude account, and your game comes back by itself. To move it to the Windows or
            iPhone app or the website, copy the backup here and paste it there: Vault, Data, Copy backup, then Paste a backup on the other side. Update
            that app first.
          </p>
        </div>
        <Link to="/vault/data" className="self-start no-underline">
          Open Data to copy a backup
        </Link>
      </Section>
    </>
  );
}
