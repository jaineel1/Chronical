/** The lead line of the Today node: "Today, Thu 26 Nov" and the day number. */
export function TodayHead({ label, dayNo }: { label: string; dayNo?: number }) {
  return (
    <p className="m-0 flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
      <span className="font-display text-[22px] font-semibold leading-[28px]">{label}</span>
      {dayNo !== undefined ? <span className="text-[13px] text-ash">Day {dayNo}</span> : null}
    </p>
  );
}
