import { Link } from 'react-router';
import { dayNumber } from '@/lib/dates';
import { Section } from '@/ui/primitives';
import { WizardFrame } from './WizardFrame';
import { useWizard } from './wizard';

/** A closing page for anyone who lands on /onboarding/done: where the game stands and the way in. */
export function DoneStep() {
  const { profile } = useWizard();
  const onboarded = !!profile?.onboardedAt;
  const day = profile?.startedAt && onboarded ? dayNumber(profile.startedAt, profile.settings.rolloverHour) : 0;

  return (
    <WizardFrame title="Chronicle" meta={onboarded ? `Day ${day}` : 'Day 0'}>
      <Section tone="bone" className="gap-4">
        {onboarded ? (
          <>
            <p className="letter">
              <span className="drop">T</span>he game is running. Your routines are on the Campfire, your goals are on the Map, and the game master
              writes again after tonight&apos;s log.
            </p>
            <Link to="/" className="link self-start">
              Open the morning letter
            </Link>
          </>
        ) : (
          <>
            <p className="letter">
              <span className="drop">T</span>he Origin Sheet is not finished yet. It saves as you go, so you can pick it up where you left it.
            </p>
            <Link to="/onboarding" className="link self-start">
              Back to the Origin Sheet
            </Link>
          </>
        )}
      </Section>
    </WizardFrame>
  );
}
