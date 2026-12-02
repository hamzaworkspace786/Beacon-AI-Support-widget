"use client";

// Shows a date and time in the viewer's own time zone. The server doesn't know it,
// so the words can differ between the server's first draw and the browser's, and
// suppressHydrationWarning says that is expected.
export function LocalTime({ iso, withTime = true }: { iso: string; withTime?: boolean }) {
  const date = new Date(iso);
  const text = date.toLocaleString(
    undefined,
    withTime ? { dateStyle: "medium", timeStyle: "short" } : { dateStyle: "medium" },
  );

  return (
    <time dateTime={iso} suppressHydrationWarning>
      {text}
    </time>
  );
}
