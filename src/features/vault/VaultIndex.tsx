import { useEffect, useState } from 'react';
import { getDesktopInstall, isHosted, type DesktopInstall } from '@/lib/claude/host';
import { Button, Section, SectionHeader } from '@/ui/primitives';
import { plural } from './format';
import { usePromptCount } from './queries';
import { RowLink, VaultPage } from './VaultPage';

const SECTIONS = [
  { to: 'archive', title: 'Archive', sub: 'Every prompt and reply, searchable' },
  { to: 'letters', title: 'Letters', sub: 'Every morning letter and the affirmations you kept' },
  { to: 'origin', title: 'Origin Sheet', sub: 'Your answers, the State of Me, the origin prompt' },
  { to: 'settings', title: 'Settings', sub: 'Name, day rollover, deep mode, money, models, API key' },
  { to: 'timetable', title: 'Timetable', sub: 'Your weekly classes, so Now and the plans fit around them' },
  { to: 'meals', title: 'Meals', sub: 'Saved meals with grams, calories and macros' },
  { to: 'data', title: 'Data', sub: 'Backup, import, exports, start over' },
  { to: 'sync', title: 'Sync', sub: 'Same game on the laptop and the iPhone, through GitHub' },
  { to: 'guide', title: 'Guide', sub: 'Night 1: how the loop works' },
] as const;

/** In the claude.ai build, opened in the Claude desktop app: put Chronicle in its own window. */
function InstallApp() {
  const [install, setInstall] = useState<DesktopInstall | null>(null);
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    if (!isHosted()) return;
    let live = true;
    void (async () => {
      const i = await getDesktopInstall();
      const state = await i?.state().catch(() => undefined);
      if (live && i && state === 'available') setInstall(i);
    })();
    return () => {
      live = false;
    };
  }, []);
  if (!install) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
      <span className="text-[14px] text-ash">{asked ? 'Claude is asking where to install it.' : 'Chronicle in its own window, with its own icon.'}</span>
      <Button
        variant="outline"
        onClick={() => {
          setAsked(true);
          void install.request().catch(() => setAsked(false));
        }}
      >
        Install as an app
      </Button>
    </div>
  );
}

export function VaultIndex() {
  const count = usePromptCount();
  return (
    <VaultPage title="Vault" meta={count === undefined ? undefined : plural(count, 'prompt')} back={null}>
      <p className="m-0 px-1 text-ash">Everything you have lived, kept on this device.</p>
      <SectionHeader title="The Vault" note="local first" />
      <Section className="gap-0">
        {SECTIONS.map((s) => (
          <RowLink key={s.to} to={`/vault/${s.to}`} title={s.title} sub={s.sub} testId={`vault-${s.to}`} />
        ))}
        <InstallApp />
      </Section>
    </VaultPage>
  );
}
