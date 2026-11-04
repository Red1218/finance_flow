// Each change to a stored list reads the whole list, edits it and writes it
// back. Run overlapping changes one at a time, or the last write wins and the
// other change is lost (an SMS arriving while you dismiss one, say).
export function serialized<T>(read: () => Promise<T>, write: (value: T) => Promise<void>) {
  let last: Promise<unknown> = Promise.resolve();
  return (edit: (value: T) => T): Promise<void> => {
    const run = last.then(async () => write(edit(await read())));
    last = run.catch(() => {});
    return run;
  };
}
