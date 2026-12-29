type Job = () => Promise<void>;

/**
 * At most `limit` jobs at once. Owners take turns, so someone with a hundred shots doesn't
 * make the others wait for all of them. Jobs of one owner run in the order they were added.
 */
export class Queue {
  /** Owners in the order of their turns. An owner without waiting jobs is not here. */
  private readonly waiting = new Map<string, Job[]>();
  private running = 0;

  constructor(private readonly limit: number) {}

  add(owner: string, job: Job): void {
    const jobs = this.waiting.get(owner);
    if (jobs) jobs.push(job);
    else this.waiting.set(owner, [job]);
    this.next();
  }

  private next(): void {
    while (this.running < this.limit) {
      const [turn] = this.waiting;
      if (!turn) return;
      const [owner, jobs] = turn;
      const job = jobs.shift() as Job;
      // To the end of the line.
      this.waiting.delete(owner);
      if (jobs.length > 0) this.waiting.set(owner, jobs);

      this.running++;
      // One failed job must free its slot and leave the others alone.
      void job()
        .catch((error) => console.error("Queue job crashed:", error))
        .finally(() => {
          this.running--;
          this.next();
        });
    }
  }
}
