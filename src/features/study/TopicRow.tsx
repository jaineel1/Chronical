import { useState, type FormEvent } from 'react';
import { TOPIC_NAME_CHARS, studyRepo } from '@/data/studyRepo';
import type { StudyTopic } from '@/data/types';
import { dayLabel } from '@/features/trackers/lib/format';
import { Button, TextInput } from '@/ui/primitives';
import { LEVEL_STEPS, LEVEL_WORDS, minutesText } from './readiness';

/** Four small steps, Not started to Exam ready; a tap sets the level and marks the topic touched today. */
export function LevelSteps({ topic, today }: { topic: StudyTopic; today: string }) {
  return (
    <div role="group" aria-label={`${topic.name}: how far`} className="grid grid-cols-4 gap-1" data-testid="level-steps">
      {LEVEL_STEPS.map((word, level) => {
        const on = topic.level === level;
        return (
          <button
            key={word}
            type="button"
            aria-pressed={on}
            aria-label={`${topic.name}: ${LEVEL_WORDS[level]}`}
            title={LEVEL_WORDS[level]}
            onClick={() => void studyRepo.setLevel(topic.id, level, today)}
            className={`flex min-h-11 min-w-[3.75rem] cursor-pointer items-center justify-center rounded-inner border-0 px-1.5 text-[13px] leading-tight ${on ? 'bg-chalk text-bone-ink' : 'bg-slate-2 text-chalk hover:bg-line'}`}
            data-testid={`level-${level}`}
          >
            {word}
          </button>
        );
      })}
    </div>
  );
}

function touched(topic: StudyTopic, today: string): string {
  const parts = [topic.minutes ? minutesText(topic.minutes) : '', topic.lastOn ? `last ${dayLabel(topic.lastOn, today)}` : 'not touched yet'];
  return parts.filter(Boolean).join(', ');
}

/** One topic: its name, minutes and when it was last touched, and the level steps. With `editable`, rename and remove. */
export function TopicRow({ topic, today, editable = false, subjectName }: { topic: StudyTopic; today: string; editable?: boolean; subjectName?: string }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(topic.name);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (name.trim()) await studyRepo.renameTopic(topic.id, name);
    setEditing(false);
  };
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-t border-line py-2.5 first:border-t-0" data-testid="topic-row">
      {editing ? (
        <form onSubmit={(e) => void save(e)} className="flex min-w-0 flex-1 basis-full items-center gap-2">
          <TextInput
            value={name}
            maxLength={TOPIC_NAME_CHARS}
            aria-label="Topic name"
            autoFocus
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setEditing(false);
            }}
          />
          <Button variant="outline" type="submit">
            Save
          </Button>
          <Button variant="text" type="button" className="min-h-11" onClick={() => void studyRepo.removeTopic(topic.id)} aria-label={`Remove ${topic.name}`}>
            Remove
          </Button>
        </form>
      ) : (
        <span className="flex min-w-[9rem] flex-1 flex-col">
          <span className="leading-snug">
            {topic.name}
            {subjectName ? <span className="text-ash">, {subjectName}</span> : null}
          </span>
          <span className="flex flex-wrap items-center gap-x-3 text-[13px] text-ash">
            <span>{touched(topic, today)}</span>
            {editable ? (
              <Button variant="text" type="button" className="hit text-[13px]" onClick={() => setEditing(true)} aria-label={`Edit ${topic.name}`}>
                Edit
              </Button>
            ) : null}
          </span>
        </span>
      )}
      <LevelSteps topic={topic} today={today} />
    </li>
  );
}
