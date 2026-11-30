# Round 10: study (subjects, exams, how ready he is)

Place: Journey, chip "Study" (last in the row). Routes `/study` (list) and `/study/:id` (one subject).

## Data
- `src/data/studyRepo.ts`: subjects (add, update with `null` to clear, archive / bring back, list with topics,
  nearest exam first, `addSubjectMinutes`), topics (`addTopics` adds only names the subject lacks, case and
  marks ignored; `setLevel` 0-3; `addMinutes`; rename; remove), `nextExams(today)`.
- Two OPTIONAL fields on `StudySubject`: `minutes` and `lastOn`, for work logged on a subject with no topic.
  No migration (every reader treats them as absent = 0 / never).
- Demo: Discrete mathematics (exam in 6 days, 08:00), Operating systems (exam on the day the seeded Coming up
  item "Operating systems mid-sem" has, 09:30), Engineering economics (no exam); 4-6 topics each.
  The Discrete maths exam has no Coming up item in the demo (seed's dated rows are not mine).

## Part (`src/features/study/part.ts`)
- `plan.subjects` [{name, code, examDate, examTime, topics}]: finds a subject by name, code or initials ("OS"),
  creates it when none; `examDate: 'none'` clears. Kept line says "Coming up has it" or "not in Coming up yet"
  so Claude files the exam date once (the rule asks it to check before adding a dated item).
- `log.study` [{subject, topic, minutes, level}]: minutes add up; level moves only when given; a topic he names
  that is new is created; no topic puts minutes on the subject. Unknown subject is a problem, never created.
  Declared as an array of plain objects (inner names in toolNotes) to stay under the 350-byte budget (278 now).
- Look `study` (all, or `name` for one), screen `study`, context "## Exams ahead" (next 21 days, readiness,
  three least ready of the nearest), space `/study` with a note of the open subject.
- Pure logic in `readiness.ts`: readiness = mean level / 3 as %, `studyNext` (nearest exam's least ready
  first, ties by longest untouched), countdown words.

## Do not break
- No model call anywhere; "Ask Claude what to study today" only shows when `session.online`.
- A retried `log.study` call adds its minutes twice (no per-entry id to dedupe on).
- `src/app/HubStrip.test.tsx` and `e2e/smoke.spec.ts` list the Journey chips; both now end in 'Study'.
