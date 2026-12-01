import { useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { PROJECT_CLIENT_CHARS, PROJECT_LINK_CHARS, PROJECT_NAME_CHARS, PROJECT_OUTCOME_CHARS, cleanLink, projectRepo } from '@/data/projectRepo';
import type { Project } from '@/data/types';
import { Button, TextInput } from '@/ui/primitives';

/** A project's details fixed by hand: name, client, due day, what done means, link. Enter saves, Escape cancels. */
export function ProjectForm({ project, onDone }: { project: Project; onDone(): void }) {
  const [name, setName] = useState(project.name);
  const [client, setClient] = useState(project.client ?? '');
  const [due, setDue] = useState(project.dueDate ?? '');
  const [outcome, setOutcome] = useState(project.outcome ?? '');
  const [link, setLink] = useState(project.link ?? '');
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError('A project needs a name.');
      return;
    }
    if (link.trim() && !cleanLink(link)) {
      setError('A link is a web address that starts with http or https.');
      return;
    }
    setError(null);
    await projectRepo.update(project.id, { name, client, dueDate: due || null, outcome, link });
    onDone();
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onDone();
    }
  }

  const field = (label: string, input: ReactNode) => (
    <label className="flex min-w-[10rem] flex-1 flex-col gap-1.5">
      <span className="text-[13px] text-ash">{label}</span>
      {input}
    </label>
  );

  return (
    <form className="flex flex-col gap-3 pt-2" onSubmit={(e) => void submit(e)} onKeyDown={onKey} data-testid="project-form">
      <div className="flex flex-wrap gap-2">
        {field('Name', <TextInput value={name} maxLength={PROJECT_NAME_CHARS} onChange={(e) => setName(e.target.value)} autoFocus data-testid="project-name" />)}
        {field('Client', <TextInput value={client} maxLength={PROJECT_CLIENT_CHARS} onChange={(e) => setClient(e.target.value)} data-testid="project-client" />)}
      </div>
      <div className="flex flex-wrap gap-2">
        {field('Due', <TextInput type="date" value={due} onChange={(e) => setDue(e.target.value)} data-testid="project-due" />)}
        {field('Link', <TextInput value={link} maxLength={PROJECT_LINK_CHARS} placeholder="https://" onChange={(e) => setLink(e.target.value)} data-testid="project-link" />)}
      </div>
      {field('Done means', <TextInput value={outcome} maxLength={PROJECT_OUTCOME_CHARS} onChange={(e) => setOutcome(e.target.value)} data-testid="project-outcome" />)}
      {error ? (
        <p className="m-0 text-[14px] text-bad" role="alert">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-4">
        <Button type="submit" variant="outline" data-testid="project-save">
          Save
        </Button>
        <Button type="button" variant="text" className="min-h-11" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
