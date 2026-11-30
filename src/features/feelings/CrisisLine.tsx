/**
 * Always at the bottom of the Feelings screen. The words are fixed: do not reword them, and keep the
 * numbers as `tel:` links (checked against the Ministry of Health's pages on 29 Nov 2026).
 */
export function CrisisLine() {
  return (
    <p className="m-0 max-w-[60ch] px-1 pt-2 text-[14px] leading-[1.6] text-ash" data-testid="crisis-line">
      If you are in danger, or thinking about ending your life: call Tele-MANAS on{' '}
      <a href="tel:14416" className="link text-chalk">
        14416
      </a>{' '}
      (free, 24 hours, Government of India) or{' '}
      <a href="tel:112" className="link text-chalk">
        112
      </a>{' '}
      in an emergency. Telling one person you trust tonight matters more than anything on this screen.
    </p>
  );
}
