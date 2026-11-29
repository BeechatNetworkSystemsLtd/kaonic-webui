/** Hands `blob` to the browser as a file named `name`. */
export function saveFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** A time for file names: `2026-11-29-15-52-46`. */
export const fileStamp = (ms: number) => new Date(ms).toISOString().slice(0, 19).replace(/[:T]/g, '-');
