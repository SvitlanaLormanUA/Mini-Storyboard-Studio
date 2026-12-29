/** First in, first out, with at most `limit` jobs running at once. */
export class Queue<T> {
  private readonly waiting: T[] = [];
  private running = 0;

  constructor(
    private readonly limit: number,
    private readonly work: (job: T) => Promise<void>,
  ) {}

  add(job: T): void {
    this.waiting.push(job);
    this.next();
  }

  private next(): void {
    while (this.running < this.limit && this.waiting.length > 0) {
      const job = this.waiting.shift() as T;
      this.running++;
      // One failed job must free its slot and leave the others alone.
      void this.work(job)
        .catch((error) => console.error("Queue job crashed:", error))
        .finally(() => {
          this.running--;
          this.next();
        });
    }
  }
}
