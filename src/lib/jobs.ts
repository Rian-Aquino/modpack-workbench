import { useSyncExternalStore } from 'react';

export interface Job {
  id: string;
  label: string;
  done: number;
  total: number;
  running: boolean;
  errors: string[];
  result?: string;
}

let jobs: Job[] = [];
const listeners = new Set<() => void>();
const emit = () => {
  jobs = [...jobs];
  listeners.forEach((l) => l());
};

export function startJob(label: string, total: number) {
  const job: Job = { id: crypto.randomUUID(), label, done: 0, total, running: true, errors: [] };
  jobs.push(job);
  emit();
  return {
    tick(n = 1) {
      job.done += n;
      emit();
    },
    setTotal(t: number) {
      job.total = t;
      emit();
    },
    error(msg: string) {
      job.errors.push(msg);
      emit();
    },
    finish(result?: string) {
      job.running = false;
      job.result = result;
      emit();
      setTimeout(() => {
        if (!job.errors.length) dismissJob(job.id);
      }, 8000);
    },
  };
}

export function dismissJob(id: string) {
  jobs = jobs.filter((j) => j.id !== id);
  listeners.forEach((l) => l());
}

export function useJobs() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => jobs,
  );
}
